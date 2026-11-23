import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "되짚어 찾기",
  description: "기억 복원형 분실물 탐색 에이전트",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
