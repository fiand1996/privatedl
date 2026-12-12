import React, { useId } from "react";

interface AppLogoProps {
  className?: string;
  size?: number;
  showText?: boolean;
  hideTextOnMobile?: boolean;
  compactOnMobile?: boolean;
}

export const AppLogo: React.FC<AppLogoProps> = ({
  className = "",
  size = 28,
  showText = true,
  hideTextOnMobile = false,
  compactOnMobile = false,
}) => {
  const gradientId = useId();

  return (
    <div
      className={`flex items-center select-none ${
        compactOnMobile ? "gap-2 sm:gap-2.5" : "gap-2.5"
      } ${className}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 512 512"
        style={{ width: size, height: size }}
        className="shrink-0"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id={gradientId}
            x1="150"
            y1="100"
            x2="350"
            y2="330"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor="#F76F75" />
            <stop offset="1" stopColor="#32BDF0" />
          </linearGradient>
        </defs>
        <path
          d="M224 72a24 24 0 0 1 24-24h16a24 24 0 0 1 24 24v155h55c22 0 33 27 17 43L273 357a24 24 0 0 1-34 0L152 270c-16-16-5-43 17-43h55z"
          fill={`url(#${gradientId})`}
        />
        <path
          d="M112 326v63c0 25 20 45 45 45h99"
          fill="none"
          stroke="#FBBF24"
          strokeWidth="42"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M256 434h99c25 0 45-20 45-45v-63"
          fill="none"
          stroke="#31CFA0"
          strokeWidth="42"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showText && (
        <span
          className={`font-bold tracking-tight text-content-primary font-sans ${
            compactOnMobile ? "text-base sm:text-lg" : "text-lg"
          } ${
            hideTextOnMobile
              ? "hidden sm:inline"
              : compactOnMobile
                ? "hidden min-[360px]:inline"
                : ""
          }`}
        >
          PrivateDL
        </span>
      )}
    </div>
  );
};
