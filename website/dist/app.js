/* SnapNote website — small progressive enhancements. */
const root = document.documentElement;
const shot = document.getElementById("shot");
const SHOTS = {
  light: ["assets/workspace-light.png", 1180, 800, "SnapNote workspace in the light theme"],
  dark: ["assets/workspace-dark.png", 1180, 800, "SnapNote workspace in the dark theme"],
  quick: ["assets/quick-access.png", 560, 640, "SnapNote Alt+X quick-access window"],
};
const showShot = (key) => {
  const [src, width, height, alt] = SHOTS[key];
  Object.assign(shot, { src, width, height, alt });
  shot.closest(".window").classList.toggle("is-quick", key === "quick");
  document.querySelectorAll("[data-shot]").forEach((b) => {
    b.classList.toggle("on", b.dataset.shot === key);
    b.setAttribute("aria-pressed", String(b.dataset.shot === key));
  });
};
document.querySelectorAll("[data-shot]").forEach((b) =>
  b.addEventListener("click", () => showShot(b.dataset.shot)),
);
if (root.classList.contains("dark")) showShot("dark");

document.getElementById("theme-toggle").addEventListener("click", () => {
  const dark = root.classList.toggle("dark");
  try {
    localStorage.setItem("snapnote-site-theme", dark ? "dark" : "light");
  } catch {}
  // Keep the screenshot in step with the page unless quick access is shown.
  if (!shot.closest(".window").classList.contains("is-quick")) showShot(dark ? "dark" : "light");
});

const nav = document.getElementById("site-nav");
const menu = document.querySelector(".nav-toggle");
const setMenu = (open) => {
  nav.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
};
menu.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
nav.addEventListener("click", (e) => e.target instanceof HTMLAnchorElement && setMenu(false));
document.addEventListener("keydown", (e) => e.key === "Escape" && setMenu(false));

const copy = document.getElementById("copy-verify");
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(document.getElementById("verify-cmd").textContent);
    copy.textContent = "Copied";
  } catch {
    copy.textContent = "Select & copy";
  }
  setTimeout(() => (copy.textContent = "Copy"), 1800);
});

// Gentle reveal as sections scroll into view.
if (!matchMedia("(prefers-reduced-motion: reduce)").matches && "IntersectionObserver" in window) {
  const observer = new IntersectionObserver(
    (entries) =>
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("in");
        observer.unobserve(entry.target);
      }),
    { rootMargin: "0px 0px -40px" },
  );
  document.querySelectorAll(".features article, .window, .compare, details").forEach((el) => {
    el.classList.add("reveal");
    observer.observe(el);
  });
}

// Show the latest release tag; download links always point at /releases/latest.
fetch("https://api.github.com/repos/Waqar-743/SnapNote/releases/latest", {
  headers: { Accept: "application/vnd.github+json" },
  signal: AbortSignal.timeout(5000),
})
  .then((r) => (r.ok ? r.json() : null))
  .then((release) => {
    const tag = release?.tag_name;
    if (typeof tag !== "string") return;
    document.querySelector("[data-release-version]").textContent = `Download SnapNote ${tag}`;
    document.querySelector("[data-release-pill]").textContent = `${tag} · Windows 10 & 11 · Free`;
  })
  .catch(() => {}); // Keep the static labels when offline.
