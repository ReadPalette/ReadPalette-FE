import type { NextConfig } from "next";

// 백엔드 주소. 로컬은 ReadPalette-BE 기본 포트, 배포 때는 환경 변수 API_BASE_URL 로 바꾼다.
const API_BASE_URL = (process.env.API_BASE_URL ?? "http://localhost:8000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // 모든 화면이 브라우저에서 로그인(토큰) 확인 뒤에 그려지므로 '즉시 이동' 검사는
  // `export const instant` 를 직접 단 화면에서만 한다 (기본값이면 화면마다 개발 경고가 뜬다)
  experimental: {
    instantInsights: { validationLevel: "manual-warning" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // 브라우저는 같은 출처의 /api/v1/* 만 부르고, Next 서버가 백엔드로 넘긴다 (CORS 설정 불필요)
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${API_BASE_URL}/api/v1/:path*` }];
  },
};

export default nextConfig;
