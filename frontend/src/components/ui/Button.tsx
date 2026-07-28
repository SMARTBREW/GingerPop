"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { useTheme } from "@/lib/theme";
import {
  forwardRef,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { EncryptButton, type EncryptButtonProps } from "./EncryptButton";
import { encryptSizePresets, encryptVariantPresets } from "./encrypt-button-presets";
import { darkVariantPresets, sizePresets, variantPresets, type ButtonSize, type ButtonVariant } from "./button-presets";
import { WaterButton, type WaterButtonProps } from "./WaterButton";

type CommonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
  children?: ReactNode;
};

type ButtonAsButton = CommonProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof CommonProps> & {
    href?: undefined;
  };

type ButtonAsLink = CommonProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof CommonProps> & {
    href: string;
  };

export type ButtonProps = ButtonAsButton | ButtonAsLink;

function buildWaterProps(
  variant: ButtonVariant,
  size: ButtonSize,
  fullWidth: boolean,
  isDark: boolean,
  className?: string,
): WaterButtonProps {
  const preset = isDark ? darkVariantPresets[variant] : variantPresets[variant];
  const sizing = sizePresets[size];

  return {
    ...preset,
    ...sizing,
    font: { ...preset.font, ...sizing.font },
    fullWidth,
    className: cn("no-underline", className),
  };
}

function buildEncryptProps(
  variant: ButtonVariant,
  size: ButtonSize,
  fullWidth: boolean,
  className?: string,
): EncryptButtonProps {
  const preset = encryptVariantPresets[variant];
  const sizing = encryptSizePresets[size];

  return {
    ...preset,
    ...sizing,
    font: { ...preset.font, ...sizing.font },
    fullWidth,
    className: cn("no-underline", className),
  };
}

export const Button = forwardRef<HTMLButtonElement | HTMLAnchorElement, ButtonProps>(
  function Button(
    { variant = "primary", size = "md", fullWidth, className, children, href, ...rest },
    ref,
  ) {
    const { isDark } = useTheme();
    const waterProps = buildWaterProps(variant, size, !!fullWidth, isDark, className);
    const encryptProps = buildEncryptProps(variant, size, !!fullWidth, className);

    if (href) {
      const {
        type: _type,
        disabled,
        href: _href,
        ...linkRest
      } = rest as ButtonAsLink & {
        type?: string;
        disabled?: boolean;
      };

      return (
        <Link
          ref={ref as React.Ref<HTMLAnchorElement>}
          href={href}
          className={cn(
            "inline-flex no-underline",
            fullWidth && "w-full",
            disabled && "pointer-events-none opacity-50",
          )}
          aria-disabled={disabled || undefined}
          tabIndex={disabled ? -1 : undefined}
          {...linkRest}
        >
          {isDark ? (
            <WaterButton {...waterProps} as="div" press={false}>
              {children}
            </WaterButton>
          ) : (
            <EncryptButton {...encryptProps} as="div">
              {children}
            </EncryptButton>
          )}
        </Link>
      );
    }

    const buttonRest = rest as ButtonAsButton;

    if (isDark) {
      return (
        <WaterButton
          ref={ref as React.Ref<HTMLButtonElement>}
          {...waterProps}
          {...buttonRest}
        >
          {children}
        </WaterButton>
      );
    }

    return (
      <EncryptButton
        ref={ref as React.Ref<HTMLButtonElement>}
        {...encryptProps}
        {...buttonRest}
      >
        {children}
      </EncryptButton>
    );
  },
);

Button.displayName = "Button";
