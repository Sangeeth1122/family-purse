/** The Family Purse logo as a small tile, the same picture as the home-screen
 *  icon. It carries its own cream background because the purse is drawn in
 *  black, which would vanish on the night themes. Decoration only: the name is
 *  always written nearby or already known. */
export default function BrandMark({ size = 36 }: { size?: number }) {
  return (
    // A tiny static file; next/image would only add a round trip.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/app-icon-192.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className="shrink-0"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        boxShadow: "0 0 0 1px rgba(17, 17, 17, 0.07)",
      }}
    />
  );
}
