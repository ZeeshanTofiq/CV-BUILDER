import React, { useEffect, useId, useRef } from "react";
import { LoaderCircle, X } from "lucide-react";

export const Btn = ({ variant = "ghost", size = "md", className = "", loading = false, disabled, children, ...rest }) => {
  /* `hidden` and `inline-flex` are both display utilities, and CSS resolves
     them by stylesheet order, not by the order they appear in the attribute.
     Tailwind emits .inline-flex after .hidden, so a baked in inline-flex would
     silently beat any `hidden md:inline-flex` a caller passes and the button
     would never hide. Stand the base display down when the caller is managing
     it. */
  const managesDisplay = /(^|\s)hidden(\s|$)/.test(className);
  const base = `${managesDisplay ? "" : "inline-flex"} items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:opacity-40 disabled:cursor-not-allowed`;
  const sizes = { sm: "text-xs px-2 py-1", md: "text-sm px-3 py-1.5", icon: "p-1.5" };
  const styles = {
    primary: "text-white",
    solid: "bg-stone-900 text-white hover:bg-stone-700",
    outline: "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50",
    ghost: "text-stone-600 hover:bg-stone-100 hover:text-stone-900",
    danger: "text-white",
  };
  const inline =
    variant === "primary" ? { background: "#0F4C4C" } :
    variant === "danger" ? { background: "#B91C1C" } : undefined;
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      // A loading button is disabled, but disabled:opacity-40 would wash the
      // spinner out until it reads as broken rather than working. Inline style
      // beats the class, so put the opacity back and say "wait", not "no".
      style={{ ...inline, ...(loading ? { opacity: 1, cursor: "wait" } : null), ...(rest.style || {}) }}
      className={`${base} ${sizes[size]} ${styles[variant] || styles.ghost} ${className}`}
    >
      {loading && <LoaderCircle size={size === "sm" ? 12 : 14} className="animate-spin shrink-0" />}
      {/* display:contents keeps the flex gap and the label exactly where they
          were, while the button's own icon steps aside for the spinner. The
          button never changes width mid-save. */}
      <span className={loading ? "contents [&>svg]:hidden" : "contents"}>{children}</span>
    </button>
  );
};

export const Field = ({ label, hint, children }) => (
  <label className="block mb-3">
    <span className="block text-xs font-semibold tracking-wide text-stone-600 mb-1">{label}</span>
    {children}
    {hint && <span className="block text-[11px] text-stone-400 mt-1">{hint}</span>}
  </label>
);

export const inputCls =
  "w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-500 focus:ring-2 focus:ring-stone-200";

export const Text = (props) => <input type="text" {...props} className={inputCls} />;
export const Select = (props) => <select {...props} className={`${inputCls} cursor-pointer`} />;
export const Area = ({ rows = 3, ...props }) => <textarea rows={rows} {...props} className={`${inputCls} resize-y leading-relaxed`} />;

export function Modal({ open, title, onClose, children, wide, full, scrollBody = true, inactive = false }) {
  const titleId = useId();
  const panelRef = useRef(null);
  useEffect(() => {
    const panel = panelRef.current;
    if (open && !inactive && panel && !panel.contains(document.activeElement)) panel.focus();
  }, [open, inactive]);

  const trapTab = (event) => {
    if (event.key !== "Tab") return;
    const controls = [...panelRef.current.querySelectorAll(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
    )].filter((control) => control.getClientRects().length && !control.closest("[inert]"));
    const first = controls[0];
    const last = controls.at(-1);
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !controls.includes(active))) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && (active === last || !controls.includes(active))) {
      event.preventDefault();
      first?.focus();
    }
  };
  useEffect(() => {
    if (!open || inactive) return;
    const h = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose, inactive]);
  if (!open) return null;
  return (
    <div
      className={`no-print fixed inset-0 z-50 flex ${full ? "" : "items-center justify-center p-4"}`}
      style={{ background: "rgba(28,25,23,.45)" }}
      onMouseDown={onClose}
      inert={inactive}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={trapTab}
        onMouseDown={(e) => e.stopPropagation()}
        className={`bg-white flex flex-col outline-none ${
          full
            ? "w-full h-full"
            : `rounded-xl shadow-2xl w-full ${wide ? "max-w-3xl" : "max-w-md"} max-h-[85vh]`
        }`}
      >
        <div className="flex items-center gap-3 px-5 py-3.5 border-b border-stone-200">
          <h3 id={titleId} className="text-sm font-semibold text-stone-900 flex-1">{title}</h3>
          <Btn size="icon" onClick={onClose} aria-label={`Close ${title}`}><X size={16} /></Btn>
        </div>
        <div className={`flex-1 min-h-0 ${scrollBody ? "overflow-y-auto px-5 py-4" : "flex flex-col"}`}>{children}</div>
      </div>
    </div>
  );
}
