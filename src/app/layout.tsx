import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans_KR, Noto_Serif_KR } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import { AuthProvider } from "@/lib/auth";
import { ToastProvider } from "@/lib/toast";
import "./globals.css";
import "./app.css";

// 제목·숫자: Noto Serif KR / 본문·버튼: IBM Plex Sans KR / 날짜·태그: IBM Plex Mono
const serif = Noto_Serif_KR({ variable: "--nf-serif", weight: ["500", "700"], subsets: ["latin"], preload: false });
const sans = IBM_Plex_Sans_KR({ variable: "--nf-sans", weight: ["400", "500", "700"], subsets: ["latin"], preload: false });
const mono = IBM_Plex_Mono({ variable: "--nf-mono", weight: ["400", "500"], subsets: ["latin"] });

export const metadata: Metadata = {
  title: "ReadPalette",
  description: "읽은 책으로 취향을 보고, 다음 책을 고르는 독서 기록 서비스",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <AuthProvider>
          <ToastProvider>
            <AppShell>{children}</AppShell>
          </ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
