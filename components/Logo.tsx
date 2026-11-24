// Retrace 로고마크. 사용자가 전달한 디자인(public/retrace-mark.png)을 그대로 쓴다.
import Image from "next/image";

const ASPECT_RATIO = 116 / 137; // retrace-mark.png 원본 비율 (width/height)

export function Logo({ size = 28 }: { size?: number }) {
  const width = Math.round(size * ASPECT_RATIO);
  return (
    <Image
      src="/retrace-mark.png"
      alt="Retrace"
      width={width}
      height={size}
      priority
    />
  );
}
