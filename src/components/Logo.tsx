import { useId } from "react";

export const LEFT = "M281 105.5A110.5 110.5 0 0 0 281 326.5Z";
export const RIGHT = "M302 138.5A110.5 110.5 0 0 1 302 359.5Z";

/** Marca: dos mitades de un disco. Monocromo (usa currentColor). */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg aria-hidden="true" viewBox="170 105 244 255" width={size} height={Math.round(size * 1.045)}>
      <path d={LEFT} fill="currentColor" />
      <path d={RIGHT} fill="currentColor" />
    </svg>
  );
}

/** Marca a color: menta = ya tiene dueño, brasa = falta asignar. */
export function ColorMark({ className, width = 190 }: { className?: string; width?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      className={className}
      role="img"
      aria-label="Un disco partido: una mitad ya tiene dueño y la otra falta por asignar"
      viewBox="170 105 244 255"
      width={width}
      height={Math.round(width * 1.045)}
    >
      <defs>
        <linearGradient id={`${id}m`} gradientUnits="userSpaceOnUse" x1="170" y1="360" x2="412" y2="105">
          <stop offset="0" stopColor="#14d98b" /><stop offset="1" stopColor="#b4f7c4" />
        </linearGradient>
        <linearGradient id={`${id}b`} gradientUnits="userSpaceOnUse" x1="170" y1="360" x2="412" y2="105">
          <stop offset="0" stopColor="#ff3d17" /><stop offset="1" stopColor="#ffb81c" />
        </linearGradient>
      </defs>
      <path d={LEFT} fill={`url(#${id}m)`} />
      <path d={RIGHT} fill={`url(#${id}b)`} />
    </svg>
  );
}

export function Brand({ large = false }: { large?: boolean }) {
  return (
    <a href="#/" className={`brand${large ? " lg" : ""}`} aria-label="Divider, inicio">
      <Mark size={large ? 26 : 22} />
      <span>Divider</span>
    </a>
  );
}
