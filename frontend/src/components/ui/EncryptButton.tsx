"use client";

import { motion, type Transition } from "motion/react";
import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type FocusEventHandler,
  type MouseEventHandler,
  type ReactElement,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";

const DEFAULTS = {
  label: "Hover Me",
  font: {
    fontFamily: "Inter, system-ui, sans-serif",
    fontWeight: 400,
    fontSize: 24,
    lineHeight: "1.2em",
    letterSpacing: "0em",
    textAlign: "left" as const,
  },
  fill: "#FFFFFF",
  textColor: "#000000",
  hoverTextColor: "#000000",
  paddingX: 48,
  paddingY: 24,
  rounded: 16,
  scrambleOptions: {
    speed: 60,
    cycles: 4,
    chars: "!@#$%^&*():{};|,.<>/?",
  },
  sweep: true,
  sweepOptions: {
    color: "#818CF8",
    speed: 7,
    count: 2,
    width: 8,
  },
  border: false,
  borderOptions: { color: "#737373", width: 1 },
  transition: {
    type: "tween",
    duration: 0.3,
    ease: "easeInOut",
  } satisfies Transition,
};

const MIN_STEP_MS = 16;

const SWEEP_SECONDS_SLOW = 2;
const SWEEP_SECONDS_FAST = 0.15;
const TRAIL_SHORT = 6;
const TRAIL_LONG = 50;
const FACE_AT = 50;
const FACE_EDGE = 1.5;
const BAND_SCALE = 1.25;
const FLIP_SHARE = 0.001;

const mapSlider = (value: number, atOne: number, atTen: number) => {
  const t = (Math.min(10, Math.max(1, value)) - 1) / 9;
  return atOne + (atTen - atOne) * t;
};

export interface ScrambleOptions {
  speed: number;
  cycles: number;
  chars: string;
}

export interface SweepOptions {
  color: string;
  speed: number;
  count: number;
  width: number;
}

export interface BorderOptions {
  color: string;
  width: number;
}

export interface EncryptButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  as?: "button" | "div";
  label?: string;
  children?: ReactNode;
  font?: CSSProperties;
  fill?: string;
  textColor?: string;
  hoverTextColor?: string;
  paddingX?: number;
  paddingY?: number;
  rounded?: number;
  scrambleOptions?: ScrambleOptions;
  sweep?: boolean;
  sweepOptions?: SweepOptions;
  border?: boolean;
  borderOptions?: BorderOptions;
  transition?: Transition;
  fullWidth?: boolean;
}

function getLabelFromChildren(children: ReactNode, fallback: string): string {
  if (typeof children === "string") return children;
  if (typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map((c) => getLabelFromChildren(c, "")).join("");
  if (children && typeof children === "object" && "props" in children) {
    const el = children as ReactElement<{ children?: ReactNode }>;
    return getLabelFromChildren(el.props.children, "");
  }
  return fallback;
}

export const EncryptButton = forwardRef<HTMLButtonElement | HTMLDivElement, EncryptButtonProps>(
  function EncryptButton(
    {
      as = "button",
      label: labelProp,
      children,
      font = DEFAULTS.font,
      fill = DEFAULTS.fill,
      textColor = DEFAULTS.textColor,
      hoverTextColor = DEFAULTS.hoverTextColor,
      paddingX = DEFAULTS.paddingX,
      paddingY = DEFAULTS.paddingY,
      rounded = DEFAULTS.rounded,
      scrambleOptions = DEFAULTS.scrambleOptions,
      sweep = DEFAULTS.sweep,
      sweepOptions = DEFAULTS.sweepOptions,
      border = DEFAULTS.border,
      borderOptions = DEFAULTS.borderOptions,
      transition = DEFAULTS.transition,
      fullWidth = false,
      className,
      style,
      disabled,
      type = "button",
      ...rest
    },
    forwardedRef,
  ) {
    const resolvedLabel = labelProp ?? getLabelFromChildren(children, DEFAULTS.label);
    const canScramble = resolvedLabel.length > 0;
    const [text, setText] = useState(resolvedLabel);
    const [hover, setHover] = useState(false);
    const rafRef = useRef<number | null>(null);

    const configRef = useRef({ label: resolvedLabel, scrambleOptions });
    configRef.current = { label: resolvedLabel, scrambleOptions };

    const borderColor = borderOptions?.color ?? DEFAULTS.borderOptions.color;
    const borderWidth = border ? (borderOptions?.width ?? 0) : 0;
    const sweepColor = sweepOptions?.color ?? DEFAULTS.sweepOptions.color;
    const sweepSeconds = mapSlider(
      sweepOptions?.speed ?? DEFAULTS.sweepOptions.speed,
      SWEEP_SECONDS_SLOW,
      SWEEP_SECONDS_FAST,
    );
    const sweepCount = Math.max(
      1,
      Math.round(sweepOptions?.count ?? DEFAULTS.sweepOptions.count),
    );
    const trail = mapSlider(
      sweepOptions?.width ?? DEFAULTS.sweepOptions.width,
      TRAIL_SHORT,
      TRAIL_LONG,
    );

    const yKeyframes: string[] = ["-100%"];
    const yTimes: number[] = [0];
    const flipKeyframes: number[] = [];
    const flipTimes: number[] = [];
    for (let i = 0; i < sweepCount; i++) {
      const downward = i % 2 === 0;
      const start = i / sweepCount;
      const end = (i + 1) / sweepCount;
      yKeyframes.push(downward ? "100%" : "-100%");
      yTimes.push(end);
      const facing = downward ? BAND_SCALE : -BAND_SCALE;
      flipKeyframes.push(facing, facing);
      flipTimes.push(
        start,
        i === sweepCount - 1 ? end : end - FLIP_SHARE / sweepCount,
      );
    }

    const stopScramble = () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      setText(configRef.current.label);
    };

    const startScramble = () => {
      if (!canScramble || disabled) return;
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      const { label: target, scrambleOptions: opts } = configRef.current;
      const chars = opts?.chars?.length
        ? opts.chars
        : DEFAULTS.scrambleOptions.chars;
      const cycles = Math.max(1, opts?.cycles ?? DEFAULTS.scrambleOptions.cycles);
      const speed = Math.max(1, opts?.speed ?? DEFAULTS.scrambleOptions.speed);
      const stepMs = Math.max(MIN_STEP_MS, 1000 / speed);
      const letters = [...target];
      const total = letters.length * cycles;

      let step = 0;
      let last = 0;
      const tick = (now: number) => {
        if (!last) last = now;
        if (now - last >= stepMs) {
          last = now;
          const scrambled = letters
            .map((char, index) => {
              if (step / cycles > index) return char;
              if (!char.trim()) return char;
              return chars[Math.floor(Math.random() * chars.length)];
            })
            .join("");
          setText(scrambled);
          step++;
          if (step >= total) {
            rafRef.current = null;
            setText(target);
            return;
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    };

    useEffect(() => {
      if (rafRef.current == null) setText(resolvedLabel);
    }, [resolvedLabel]);

    useEffect(() => {
      return () => {
        if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      };
    }, []);

    const {
      onClick,
      onFocus,
      onBlur,
      id,
      name,
      value,
      form,
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledby,
      "aria-describedby": ariaDescribedby,
      tabIndex,
    } = rest;

    const setRef = (node: HTMLButtonElement | HTMLDivElement | null) => {
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };

    const handleHoverStart = () => {
      if (disabled) return;
      setHover(true);
      startScramble();
    };

    const handleHoverEnd = () => {
      setHover(false);
      stopScramble();
    };

    const sharedStyle: CSSProperties = {
      ...style,
      position: "relative",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      boxSizing: "border-box",
      width: fullWidth ? "100%" : "fit-content",
      padding: `${paddingY}px ${paddingX}px`,
      borderRadius: rounded,
      background: fill,
      border: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : "none",
      cursor: disabled ? "not-allowed" : "pointer",
      overflow: "hidden",
      textDecoration: "none",
      whiteSpace: "nowrap",
      userSelect: "none",
      opacity: disabled ? 0.5 : 1,
      pointerEvents: disabled ? "none" : undefined,
    };

    const inner = (
      <>
        {sweep && hover && !disabled ? (
          <motion.span
            aria-hidden
            initial={{ y: "-100%", scaleY: BAND_SCALE }}
            animate={{ y: yKeyframes, scaleY: flipKeyframes }}
            transition={{
              y: {
                duration: sweepSeconds * sweepCount,
                ease: "linear",
                times: yTimes,
              },
              scaleY: {
                duration: sweepSeconds * sweepCount,
                ease: "linear",
                times: flipTimes,
              },
            }}
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 0,
              scaleX: BAND_SCALE,
              background: `linear-gradient(to bottom, transparent ${FACE_AT - trail}%, ${sweepColor} ${FACE_AT}%, transparent ${FACE_AT + FACE_EDGE}%)`,
              pointerEvents: "none",
            }}
          />
        ) : null}

        <motion.span
          initial={false}
          animate={{ color: hover ? hoverTextColor : textColor }}
          transition={transition}
          style={{
            position: "relative",
            zIndex: 1,
            display: "inline-flex",
            alignItems: "center",
            gap: "0.35rem",
            ...font,
          }}
        >
          {canScramble ? (
            <span style={{ position: "relative", display: "inline-block" }}>
              <span style={{ visibility: "hidden" }}>{resolvedLabel}</span>
              <span
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {text}
              </span>
            </span>
          ) : (
            children
          )}
        </motion.span>
      </>
    );

    if (as === "button") {
      return (
        <motion.button
          ref={setRef}
          type={type}
          disabled={disabled}
          aria-label={ariaLabel ?? resolvedLabel}
          initial={false}
          onHoverStart={handleHoverStart}
          onHoverEnd={handleHoverEnd}
          className={cn(className)}
          style={sharedStyle}
          onClick={onClick}
          onFocus={onFocus}
          onBlur={onBlur}
          id={id}
          name={name}
          value={value}
          form={form}
          aria-labelledby={ariaLabelledby}
          aria-describedby={ariaDescribedby}
          tabIndex={tabIndex}
        >
          {inner}
        </motion.button>
      );
    }

    return (
      <motion.div
        ref={setRef}
        aria-label={ariaLabel ?? resolvedLabel}
        initial={false}
        onHoverStart={handleHoverStart}
        onHoverEnd={handleHoverEnd}
        className={cn(className)}
        style={sharedStyle}
        onClick={onClick as MouseEventHandler<HTMLDivElement> | undefined}
        onFocus={onFocus as FocusEventHandler<HTMLDivElement> | undefined}
        onBlur={onBlur as FocusEventHandler<HTMLDivElement> | undefined}
        id={id}
        aria-labelledby={ariaLabelledby}
        aria-describedby={ariaDescribedby}
        tabIndex={tabIndex}
      >
        {inner}
      </motion.div>
    );
  },
);

EncryptButton.displayName = "EncryptButton";
