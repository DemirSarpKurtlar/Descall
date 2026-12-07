// The "device information" a request may carry: operating system, browser and device kind
// read from the user agent here, shown to the person before sending, and nothing else
// (no screen size, no fingerprint). Pure, selftested.

export function describeDevice(ua = "", { touch = false } = {}) {
  const s = String(ua || "");
  let os = "";
  if (/iPhone/.test(s)) os = "iOS";
  else if (/iPad/.test(s) || (/Macintosh/.test(s) && touch)) os = "iPadOS";
  else if (/Android/.test(s)) os = "Android";
  else if (/Windows NT 10/.test(s)) os = "Windows";
  else if (/Windows/.test(s)) os = "Windows";
  else if (/Mac OS X|Macintosh/.test(s)) os = "macOS";
  else if (/CrOS/.test(s)) os = "ChromeOS";
  else if (/Linux/.test(s)) os = "Linux";

  let browser = "";
  const m = (re) => s.match(re);
  let v;
  if ((v = m(/Edg\/(\d+)/))) browser = `Edge ${v[1]}`;
  else if ((v = m(/OPR\/(\d+)/))) browser = `Opera ${v[1]}`;
  else if ((v = m(/SamsungBrowser\/(\d+)/))) browser = `Samsung Internet ${v[1]}`;
  else if ((v = m(/Firefox\/(\d+)/)) || (v = m(/FxiOS\/(\d+)/))) browser = `Firefox ${v[1]}`;
  else if ((v = m(/CriOS\/(\d+)/)) || (v = m(/Chrome\/(\d+)/))) browser = `Chrome ${v[1]}`;
  else if ((v = m(/Version\/(\d+)[\d.]*.*Safari/))) browser = `Safari ${v[1]}`;

  let kind = "desktop";
  if (/iPad/.test(s) || (os === "iPadOS") || (/Android/.test(s) && !/Mobile/.test(s))) kind = "tablet";
  else if (/Mobi|iPhone|Android/.test(s)) kind = "phone";

  return { os, browser, kind, app: "web" };
}

/** Chips shown under "Add device information" (empty parts left out). */
export function deviceChips(d) {
  if (!d) return [];
  return [d.os, d.browser, d.kind].filter(Boolean);
}
