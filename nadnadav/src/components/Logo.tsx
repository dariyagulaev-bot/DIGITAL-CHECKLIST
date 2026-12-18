/** The official Nadnadav logo: Daria and Nadav, as drawn. Only resized, never altered. */
const base = import.meta.env.BASE_URL;

export function Logo({ size = 40, className = '', eager }: { size?: number; className?: string; eager?: boolean }) {
  return (
    <img
      className={`logo-img ${className}`}
      src={`${base}brand/logo-${size > 96 ? 512 : size > 48 ? 256 : 128}.webp`}
      srcSet={`${base}brand/logo-128.webp 128w, ${base}brand/logo-256.webp 256w, ${base}brand/logo-512.webp 512w`}
      sizes={`${size}px`}
      width={size}
      height={size}
      alt="נדנדב: דריה ונדב"
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
    />
  );
}

/** Opening screen: logo, name and slogan, with a short entrance animation. */
export function Splash() {
  const words = 'בית אחד. שני אנשים. אחריות משותפת.'.split(' ');
  return (
    <div className="splash" aria-hidden="true">
      <div className="halo"><Logo size={200} eager /></div>
      <div className="word">נדנדב</div>
      <div className="slogan">{words.map((w, i) => <span key={i} style={{ animationDelay: `${0.5 + i * 0.07}s` }}>{w}&nbsp;</span>)}</div>
    </div>
  );
}
