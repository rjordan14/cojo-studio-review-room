"use client";
import { useEffect, useRef } from "react";

// Placed inside a GET filter form: applies the filters as soon as a menu,
// checkbox or date changes, so there's no need to press Apply. Typed
// searches still apply on Enter or the Apply button.
export default function AutoSubmit() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const onChange = (e: Event) => {
      const t = e.target as HTMLInputElement | HTMLSelectElement;
      if (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && ["checkbox", "radio", "date"].includes(t.type))) {
        form.requestSubmit();
      }
    };
    form.addEventListener("change", onChange);
    return () => form.removeEventListener("change", onChange);
  }, []);
  return <span ref={ref} hidden />;
}
