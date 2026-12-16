// Minimalist Focus ambient corner halo backdrop (top-left AIESEC Blue + top-right warm Amber).
// Zero center-crossing patterns so typography and scrolled Brand Kit sections stay crisp.

export function PageRibbonBackdrop({ variant = "hero", className = "" }) {
  const variantClass = variant ? `is-${variant}` : "";
  return (
    <div
      className={`page-ribbon-backdrop ${variantClass} ${className}`.trim()}
      aria-hidden="true"
    />
  );
}
