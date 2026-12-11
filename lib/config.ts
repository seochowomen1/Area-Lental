import { z } from "zod";
import { ROOMS_WITH_ALL } from "./space";

/**
 * 관리자 페이지용 공간 목록 (전체 옵션 포함)
 * lib/space.ts에서 import하여 사용하므로 데이터 일관성 보장
 */
export const ROOMS = ROOMS_WITH_ALL;


export const EQUIPMENT_FEE_KRW = {
  laptop: 10000,
  projector: 10000,
  audio: 10000
} as const;

/** 강의실 기자재 라벨 */
export const LECTURE_EQUIPMENT_LABELS: Record<keyof typeof EQUIPMENT_FEE_KRW, string> = {
  laptop: "노트북",
  projector: "빔프로젝터",
  audio: "음향",
} as const;

/** E-스튜디오 전용 촬영장비 사용료 (1일 1회 과금) */
export const STUDIO_EQUIPMENT_FEE_KRW = {
  mirrorless: 10000,
  camcorder: 10000,
  wirelessMic: 10000,
  pinMic: 5000,
  rodeMic: 10000,
  electronicBoard: 20000,
} as const;

/** E-스튜디오 촬영장비 라벨 */
export const STUDIO_EQUIPMENT_LABELS: Record<keyof typeof STUDIO_EQUIPMENT_FEE_KRW, string> = {
  mirrorless: "미러리스 소니 알파 A6400 (배터리 NP-FW50 + 128G SD 메모리 + AC-UUD12충전기)",
  camcorder: "캠코더 sony FDR-AX700",
  wirelessMic: "보야 듀얼 채널 무선 마이크 5개",
  pinMic: "보야 핀 마이크 1개",
  rodeMic: "로데 비디오 마이크 + 마이크 스탠드 로데 PSA1",
  electronicBoard: "전자칠판(65인치) + 모니터링 모니터(43인치) + LG노트북",
} as const;

export const OPERATING_RULES = {
  weekday: { start: "10:00", end: "17:00" },
  tuesday: { start: "10:00", end: "20:00" },
  // 토요일 운영시간: 10:00~12:00
  saturday: { start: "10:00", end: "12:00" }
};

/**
 * 사용자 화면에 고정 노출할 운영시간 안내 문구
 * (대표 사이트 톤/표기 방식에 맞춰 한 줄로 유지)
 */
/**
 * 관리자 서면 접수 등록(종이·이메일 신청서) 때만 쓰는 강의실 평일 마감 시각 (2026-11-18 사용자 확정)
 * 온라인 신청은 OPERATING_RULES.weekday(17:00) 그대로 · E-스튜디오·화·토는 바꾸지 않음
 */
export const OFFLINE_LECTURE_WEEKDAY_END = "18:00";

/**
 * 특정 날짜·공간만 마감 시각을 늦추는 예외 (온라인 신청·서면 등록 모두 적용)
 * - 그날 평소 마감보다 늦을 때만 효과가 있음 · 일요일·공휴일(휴관)은 열리지 않음
 * - 지난 날짜 줄은 지워도 됨
 */
export const OPERATING_END_EXCEPTIONS: ReadonlyArray<{ roomId: string; date: string; end: string }> = [
  // 2026-12-14(월) 북카페 18:00까지 (2026-12-11 사용자 요청)
  { roomId: "bookcafe", date: "2026-12-14", end: "18:00" },
];

/** 그 공간·날짜에 걸린 마감 예외 시각(없으면 undefined) */
export function operatingEndException(roomId: string | undefined | null, dateYmd: string): string | undefined {
  if (!roomId) return undefined;
  return OPERATING_END_EXCEPTIONS.find((x) => x.roomId === roomId && x.date === dateYmd)?.end;
}

export const OPERATING_NOTICE_TEXT = "평일 10~17 / 화 10~20 / 토 10~12 (일·공휴일 휴관)";

export const UPLOAD = {
  maxFiles: 3,
  maxBytesPerFile: 10 * 1024 * 1024,
  allowedMime: ["application/pdf", "image/png", "image/jpeg"],
  accept: [".pdf", ".png", ".jpg", ".jpeg"]
};

/**
 * 파일 매직 바이트(시그니처)로 실제 파일 형식을 검증합니다.
 * MIME 타입 스푸핑 방지용.
 */
export function validateFileMagicBytes(buf: ArrayBuffer): { ok: boolean; detectedType: string } {
  const bytes = new Uint8Array(buf).slice(0, 8);
  // PDF: %PDF
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return { ok: true, detectedType: "application/pdf" };
  }
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
    return { ok: true, detectedType: "image/png" };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return { ok: true, detectedType: "image/jpeg" };
  }
  return { ok: false, detectedType: "unknown" };
}

/**
 * MOCK_MODE=true 일 때는 Google/SMTP 없이도 로컬에서 “전체 흐름(신청→관리자목록→승인/반려→출력/엑셀)” 테스트가 가능하도록
 * 환경변수를 최소 요구로 낮춥니다.
 */
/**
 * ADMIN_PASSWORD: 최소 8자, 영문+숫자 포함 필수
 * (운영 환경에서는 특수문자 포함 12자 이상 권장)
 */
const adminPasswordSchema = z
  .string()
  .min(8, "ADMIN_PASSWORD는 최소 8자 이상이어야 합니다.")
  .regex(
    /^(?=.*[A-Za-z])(?=.*\d).{8,}$/,
    "ADMIN_PASSWORD는 영문과 숫자를 모두 포함해야 합니다."
  );

export const MockEnvSchema = z.object({
  MOCK_MODE: z.literal("true"),
  ADMIN_PASSWORD: adminPasswordSchema,
  APP_BASE_URL: z.string().url()
});

export const FullEnvSchema = z.object({
  MOCK_MODE: z.string().optional(),

  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().min(10),
  GOOGLE_SHEET_ID: z.string().min(10),
  GOOGLE_DRIVE_FOLDER_ID: z.string().min(10),

  ADMIN_PASSWORD: adminPasswordSchema,

  SMTP_HOST: z.string().min(3),
  SMTP_PORT: z.string().min(2),
  SMTP_USER: z.string().min(1),
  SMTP_PASS: z.string().min(1),
  SMTP_FROM: z.string().email(),

  ADMIN_NOTIFY_EMAIL: z.string().email(),
  APP_BASE_URL: z.string().url()
});

export type FullEnv = z.infer<typeof FullEnvSchema>;
export type MockEnv = z.infer<typeof MockEnvSchema>;
export type AppEnv = FullEnv | MockEnv;

export function isMockEnv(env: AppEnv): env is MockEnv {
  return "MOCK_MODE" in env && env.MOCK_MODE === "true";
}

/** 개인정보 보존기한 (년) — 개인정보보호법 제21조 */
export const RETENTION_YEARS = 3;
