// F8: 확인/수신거부 클릭 후 보여줄 아주 단순한 안내 페이지. API 라우트 2곳에서
// 공유한다.
import { BRAND_NAME } from "@/config/brand";

export function watchHtmlPage(title: string, message: string): string {
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} - ${BRAND_NAME}</title>
</head>
<body style="font-family:system-ui,sans-serif;max-width:480px;margin:80px auto;text-align:center;color:#1f2937;">
  <h1 style="font-size:1.25rem;">${title}</h1>
  <p style="color:#4b5563;">${message}</p>
</body>
</html>`;
}
