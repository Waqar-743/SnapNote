import type { ButtonHTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";
import logoDark from "../assets/logo-dark.png";
import logoWhite from "../assets/logo-white.png";

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  icon: LucideIcon;
  size?: number;
};

/** An accessible icon-only button; the label doubles as its tooltip. */
export function IconButton({
  label,
  icon: Icon,
  size = 16,
  className = "",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`}
      aria-label={label}
      title={rest.title ?? label}
      {...rest}
    >
      <Icon size={size} />
    </button>
  );
}

export function Brand({ dark, size = 28 }: { dark: boolean; size?: number }) {
  return (
    <span className="brand">
      <img src={dark ? logoWhite : logoDark} alt="" width={size} height={size} draggable={false} />
      <span className="wordmark">
        <span className="brand-snap">Snap</span>
        <span className="brand-note">Note</span>
      </span>
    </span>
  );
}
