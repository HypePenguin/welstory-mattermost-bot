export interface Attachment {
  title: string;
  color: string;
  text: string;
  fallback: string;
  image_url?: string;
  footer?: string;
}

export interface LunchPost {
  text: string;
  attachments: Attachment[];
}

export function parseWebhookUrl(value: string): URL {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password &&
        /\/hooks\/[^/]+\/?$/u.test(url.pathname)) {
      return url;
    }
  } catch {
    // Report the configuration name without printing the hook URL.
  }
  throw new Error("MATTERMOST_WEBHOOK_URL에 HTTPS Incoming Webhook 주소를 설정하세요.");
}

export async function postLunch(
  url: URL,
  message: LunchPost,
  request: typeof fetch = fetch,
): Promise<void> {
  let response: Response;
  let body: string;
  try {
    response = await request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "오늘의 점심봇", ...message }),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    body = response.ok ? await response.text() : "";
  } catch {
    throw new Error("Mattermost 웹훅 요청이 실패했습니다. 채널에서 게시 여부를 확인한 뒤 다시 실행하세요.");
  }
  if (!response.ok) {
    throw new Error(`Mattermost 웹훅 전송 실패 (HTTP ${response.status}).`);
  }
  if (body.trim() !== "ok") {
    throw new Error("Mattermost 응답을 확인할 수 없습니다. 채널에서 게시 여부를 확인하세요.");
  }
}
