import { useRef } from 'react';

export default function GlowingCard(props) {
  // eslint-disable-next-line react/prop-types
  const { children, className = '', glowColor = '255 191 36', ...rest } = props;
  const cardRef = useRef(null);

  const updateGlow = (event) => {
    const card = cardRef.current;
    if (!card) return;
    const bounds = card.getBoundingClientRect();
    card.style.setProperty('--glow-x', `${event.clientX - bounds.left}px`);
    card.style.setProperty('--glow-y', `${event.clientY - bounds.top}px`);
    card.style.setProperty('--glow-opacity', '1');
  };

  const hideGlow = () => {
    cardRef.current?.style.setProperty('--glow-opacity', '0');
  };

  return (
    <div
      ref={cardRef}
      className={`glowing-card ${className}`}
      style={{ '--glow-color': glowColor }}
      onPointerEnter={updateGlow}
      onPointerMove={updateGlow}
      onPointerLeave={hideGlow}
      {...rest}
    >
      <span className="glowing-card__border" aria-hidden="true" />
      <span className="glowing-card__wash" aria-hidden="true" />
      <div className="glowing-card__content">{children}</div>
    </div>
  );
}
