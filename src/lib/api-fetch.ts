export class ApiRequestError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly nextAction?: string;

  constructor(
    message: string,
    options: { status: number; code?: string; nextAction?: string }
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.status = options.status;
    this.code = options.code;
    this.nextAction = options.nextAction;
  }
}

export function formatApiErrorMessage(
  error: unknown,
  fallbackAction = "Vui lòng thử lại."
): string {
  if (error instanceof ApiRequestError) {
    if (error.nextAction && !error.message.includes(error.nextAction)) {
      return `${error.message} ${error.nextAction}`.trim();
    }
    return error.message;
  }
  if (error instanceof Error && error.message.trim()) {
    return `${error.message.trim()} ${fallbackAction}`.trim();
  }
  return `Đã xảy ra lỗi không xác định. ${fallbackAction}`.trim();
}

function defaultNextActionForStatus(status: number): string {
  if (status === 401 || status === 403) {
    return "Vui lòng đăng nhập lại trang quản trị.";
  }
  if (status === 404) {
    return "Hãy làm mới dữ liệu và kiểm tra lại mục đang chọn.";
  }
  if (status === 409) {
    return "Kiểm tra lại trạng thái hiện tại trước khi thử lại.";
  }
  if (status === 503) {
    return "Kiểm tra kết nối PostgreSQL hoặc cấu hình server.";
  }
  if (status >= 500) {
    return "Thử lại sau vài giây hoặc kiểm tra log server.";
  }
  return "Kiểm tra lại dữ liệu đầu vào và thử lại.";
}

/**
 * Shared client fetch wrapper that checks res.ok and throws typed Vietnamese errors with next actions.
 */
export async function apiFetch<T>(
  input: string,
  init?: RequestInit & { nextAction?: string }
): Promise<T> {
  const { nextAction, ...fetchInit } = init ?? {};
  let res: Response;
  try {
    res = await fetch(input, fetchInit);
  } catch {
    throw new ApiRequestError("Không thể kết nối máy chủ.", {
      status: 0,
      code: "NETWORK_ERROR",
      nextAction: nextAction || "Kiểm tra kết nối mạng hoặc server local và thử lại.",
    });
  }

  const rawText = await res.text().catch(() => "");
  let payload: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    const serverMsg =
      (typeof payload?.error === "string" && payload.error.trim()) ||
      (typeof payload?.message === "string" && payload.message.trim()) ||
      `Yêu cầu thất bại (HTTP ${res.status}).`;
    const code = typeof payload?.code === "string" ? payload.code : undefined;
    throw new ApiRequestError(serverMsg, {
      status: res.status,
      code,
      nextAction: nextAction ?? defaultNextActionForStatus(res.status),
    });
  }

  return (payload ?? ({} as Record<string, unknown>)) as T;
}

