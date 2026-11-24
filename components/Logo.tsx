// Retrace 로고마크. 작은 추상 마크(산 모양 + 스파클)를 보라색 그라데이션으로.
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="retrace-logo-grad" x1="4" y1="26" x2="28" y2="6" gradientUnits="userSpaceOnUse">
          <stop stopColor="#A78BFA" />
          <stop offset="1" stopColor="#6D28D9" />
        </linearGradient>
      </defs>
      <path
        d="M4 24L12 10L17 18L20 13L28 24H4Z"
        fill="url(#retrace-logo-grad)"
      />
      <path
        d="M24 4L25.2 7.3L28.5 8.5L25.2 9.7L24 13L22.8 9.7L19.5 8.5L22.8 7.3L24 4Z"
        fill="url(#retrace-logo-grad)"
      />
    </svg>
  );
}
