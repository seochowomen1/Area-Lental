import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import { dayOfWeek, overlaps, inRangeYmd, todayYmdSeoul } from "@/lib/datetime";
import { ensureHolidaysLoaded, getHolidays } from "@/lib/holidays";
import { countGallerySelectableDays } from "@/lib/galleryCalendar";
import { buildHourSlotsForDate } from "@/lib/operating";
import { handleApiError } from "@/lib/apiResponse";
import type { RequestStatus } from "@/lib/types";
import { buildGalleryOccupancy } from "@/lib/gallery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * 특정 room/month에 대해 예약이 꽉 찬 날짜 목록을 반환합니다.
 * 사용자 캘린더에서 선택 불가 표시에 사용됩니다.
 *
 * GET /api/booked-dates?roomId=xxx&month=YYYY-MM
 * → { ok, bookedDates: string[], exhibitionEndDates: string[], prepOnlyDates: string[], holidays, holidayStatus, today, availableDayCount? }
 *   - holidayStatus: ok | stale | fallback | unavailable (audit-fix-2 R2 — 키·오류 원문은 내보내지 않는다)
 *   - today: 오늘(KST) YYYY-MM-DD — 달력의 "지난 날짜" 판정 기준
 *   - availableDayCount: 갤러리만 — 이번 달 신청 가능한 날 수(lib/galleryCalendar.ts와 같은 규칙)
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const roomId = String(searchParams.get("roomId") ?? "").trim();
    const month = String(searchParams.get("month") ?? "").trim();

    if (!roomId || !/^\d{4}-\d{2}$/.test(month)) {
      return NextResponse.json({ ok: false, message: "잘못된 요청입니다." }, { status: 400 });
    }

    const [yearStr, monthStr] = month.split("-");
    const year = parseInt(yearStr, 10);
    const m = parseInt(monthStr, 10);
    const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();

    // 공휴일 데이터 사전 로딩 (상태는 화면 경고 F-1용)
    const holidayStatus = await ensureHolidaysLoaded(year, m);
    const holidays = await getHolidays(year, m);

    const db = getDatabase();
    const [requests, blocks, schedules] = await Promise.all([
      db.getAllRequests(),
      db.getBlocks(),
      db.getClassSchedules(),
    ]);

    const conflictStatuses: RequestStatus[] = ["접수", "승인"];
    const bookedDates: string[] = [];
    // ★ 갤러리 준비·철거 규정(2026-10-19): 준비일은 날짜를 "마감"시키지 않는다
    //   (앞 전시의 마지막 날에 17:00 이후 준비 가능 · 준비일만 잡힌 날은 앞 신청의 마지막 전시일로 선택 가능)
    const galleryOcc = roomId === "gallery" ? buildGalleryOccupancy(requests, blocks) : null;
    const exhibitionEndDates: string[] = [];
    const prepOnlyDates: string[] = [];

    for (let d = 1; d <= lastDay; d++) {
      const date = `${yearStr}-${monthStr}-${String(d).padStart(2, "0")}`;
      const dow = dayOfWeek(date);

      // 일요일·공휴일은 스킵 (캘린더 UI에서 별도 표시)
      if (dow === 0) continue;

      const baseSlots = buildHourSlotsForDate(date, roomId);
      if (baseSlots.length === 0) continue;

      // 해당 날짜에 대한 기존 예약 필터
      const sameRoomRequests = galleryOcc
        ? []
        : requests.filter((r) => {
            if (r.roomId !== roomId) return false;
            if (!conflictStatuses.includes(r.status)) return false;
            return r.date === date;
          });
      const galleryExhibitionDay = galleryOcc ? galleryOcc.exhibitionDates.has(date) : false;

      const sameRoomBlocks = blocks.filter((b) => {
        if (b.roomId !== roomId && b.roomId !== "all") return false;
        const bEnd = b.endDate || b.date;
        return date >= b.date && date <= bEnd;
      });

      const sameRoomSchedules = schedules
        .filter((s) => (s.roomId === roomId || s.roomId === "all") && s.dayOfWeek === dow)
        .filter((s) => inRangeYmd(date, s.effectiveFrom || undefined, s.effectiveTo || undefined));

      // 모든 슬롯이 차단되었는지 확인
      const allSlotsTaken = baseSlots.every((slot) => {
        const byReq = galleryExhibitionDay || sameRoomRequests.some((r) => overlaps(r.startTime, r.endTime, slot.start, slot.end));
        // 갤러리 블록(내부 대관 등 날짜 범위)은 전일 차단으로 처리
        const byBlock = sameRoomBlocks.some((b) => {
          if (roomId === "gallery" && b.endDate) return true;
          return overlaps(b.startTime, b.endTime, slot.start, slot.end);
        });
        const bySched = sameRoomSchedules.some((sc) => overlaps(sc.startTime, sc.endTime, slot.start, slot.end));
        return byReq || byBlock || bySched;
      });

      if (allSlotsTaken) {
        bookedDates.push(date);
      }
      if (galleryOcc) {
        if (galleryOcc.endDates.has(date) && galleryExhibitionDay) exhibitionEndDates.push(date);
        if (galleryOcc.prepDates.has(date) && !allSlotsTaken) prepOnlyDates.push(date);
      }
    }

    const today = todayYmdSeoul();
    const availableDayCount = galleryOcc
      ? countGallerySelectableDays(month, {
          today,
          booked: new Set(bookedDates),
          holidays: new Set(holidays.map((h) => h.date)),
        })
      : undefined;

    return NextResponse.json({
      ok: true,
      bookedDates,
      /** 갤러리: 기존 전시의 마지막 날(철거일) — 다음 전시 준비일로 허용(평일 17:00·토 11:00 이후) */
      exhibitionEndDates,
      /** 갤러리: 다른 신청의 준비일만 잡힌 날 — 앞 전시의 마지막 날(종료일)로만 선택 가능 */
      prepOnlyDates,
      holidays: holidays.map((h) => ({ date: h.date, name: h.name })),
      holidayStatus,
      today,
      ...(availableDayCount !== undefined ? { availableDayCount } : {}),
    });
  } catch (e: unknown) {
    return handleApiError(e, "예약 현황 조회");
  }
}
