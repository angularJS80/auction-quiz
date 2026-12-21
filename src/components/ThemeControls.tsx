import { useEffect, useState } from "react";

const themes = [
  ["default", "기본"],
  ["light", "라이트"],
  ["sepia", "세피아"],
  ["forest", "포레스트"],
] as const;

export function ThemeControls() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState("default");

  useEffect(() => {
    const saved = localStorage.getItem("auction_365_theme_v1") || "default";
    const initial = themes.some(([id]) => id === saved) ? saved : "default";
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);

    function syncTheme(event: StorageEvent) {
      if (event.key !== "auction_365_theme_v1") return;
      const next = themes.some(([id]) => id === event.newValue) ? (event.newValue || "default") : "default";
      setTheme(next);
      document.documentElement.setAttribute("data-theme", next);
    }
    window.addEventListener("storage", syncTheme);
    return () => window.removeEventListener("storage", syncTheme);
  }, []);

  function chooseTheme(nextTheme: string) {
    setTheme(nextTheme);
    document.documentElement.setAttribute("data-theme", nextTheme);
    localStorage.setItem("auction_365_theme_v1", nextTheme);
  }

  return (
    <div className="theme-controls">
      <button type="button" className="theme-toggle" onClick={() => setOpen((current) => !current)} aria-expanded={open}>
        테마
      </button>
      {open && (
        <div className="theme-menu">
          {themes.map(([id, label]) => (
            <button type="button" key={id} className={theme === id ? "active" : ""} onClick={() => chooseTheme(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
