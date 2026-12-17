import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Only the visible workspace contributes to the sticky offset for focused fields. */
export function RunBar({
  active,
  children,
  actions,
}: {
  active: boolean;
  children: ReactNode;
  actions: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!active || !bar) return;
    const style = document.documentElement.style;
    const measure = () =>
      style.setProperty("--protocol-height", `${bar.offsetHeight}px`);
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(bar);
    return () => {
      observer?.disconnect();
      style.removeProperty("--protocol-height");
    };
  }, [active]);

  return (
    <section className="protocol panel" ref={ref}>
      <div>{children}</div>
      <div className="button-row">{actions}</div>
    </section>
  );
}
