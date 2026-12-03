/** ReadPalette 마크: 잉크 페이지 + 접힌 형광 모서리. 초록 면 위에서는 reverse 로 흰 페이지를 쓴다 */
export function Logo({ size = 24, reverse = false }: { size?: number; reverse?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 2h11l5 5v15H4z" fill={reverse ? "#FFFFFF" : "#111214"} />
      <path d="M15 2v5h5z" fill="#DDF247" />
    </svg>
  );
}
