/* SnapNote website — small progressive enhancements. */
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Mobile menu.
const nav = document.getElementById("site-nav");
const menu = document.querySelector(".nav-toggle");
const setMenu = (open) => {
  nav.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
};
menu.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
nav.addEventListener("click", (e) => e.target instanceof HTMLAnchorElement && setMenu(false));
document.addEventListener("keydown", (e) => e.key === "Escape" && setMenu(false));

// Copy the checksum command.
const copy = document.getElementById("copy-verify");
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(document.getElementById("verify-cmd").textContent);
    copy.textContent = "Copied ✓";
  } catch {
    copy.textContent = "Select & copy";
  }
  setTimeout(() => (copy.textContent = "Copy"), 1800);
});

// Reveal blocks as they scroll into view.
if (!calm && "IntersectionObserver" in window) {
  const observer = new IntersectionObserver(
    (entries) =>
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("in");
        observer.unobserve(entry.target);
      }),
    { rootMargin: "0px 0px -60px" },
  );
  document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
} else {
  document.querySelectorAll(".reveal").forEach((el) => el.classList.add("in"));
}

// Hero: walk the highlight through the quick-access clips, like arrow keys.
const clips = [...document.querySelectorAll("[data-clips] .clip")];
if (!calm && clips.length) {
  let at = 0;
  setInterval(() => {
    clips[at].classList.remove("on");
    at = (at + 1) % clips.length;
    clips[at].classList.add("on");
  }, 1900);
}

// Snippet expansion: type "sig", press Ctrl+Alt+E, watch it expand.
const editor = document.querySelector("[data-expand]");
const keys = document.querySelector("[data-expand-keys]");
if (!calm && editor && keys) {
  const intro = "Thanks for your time today!\n";
  const full = "Kind regards,\nWaqar Ahmed · SnapNote";
  const render = (abbr, out) => {
    editor.textContent = intro;
    if (abbr) editor.append(Object.assign(document.createElement("span"), { className: "abbr", textContent: abbr }));
    if (out) editor.append(Object.assign(document.createElement("span"), { className: "out", textContent: out }));
  };
  (async () => {
    for (;;) {
      render("", "");
      await wait(900);
      for (const end of [1, 2, 3]) {
        render("sig".slice(0, end), "");
        await wait(240);
      }
      await wait(700);
      keys.classList.add("pressed");
      await wait(380);
      keys.classList.remove("pressed");
      render("", full);
      await wait(3400);
    }
  })();
}

// Show the latest release; download links always point at /releases/latest.
fetch("https://api.github.com/repos/Waqar-743/SnapNote/releases/latest", {
  headers: { Accept: "application/vnd.github+json" },
  signal: AbortSignal.timeout(5000),
})
  .then((r) => (r.ok ? r.json() : null))
  .then((release) => {
    const tag = release?.tag_name;
    if (typeof tag !== "string" || !/^v?\d+(\.\d+)*$/.test(tag)) return;
    const version = tag.replace(/^v/, "");
    document.querySelector("[data-release-version]").textContent = version;
    document.querySelector("[data-release-title]").textContent = `Get SnapNote ${version} for Windows — free.`;
  })
  .catch(() => {}); // Keep the static labels when offline.
