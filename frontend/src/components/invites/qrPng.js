/** The invite QR (server SVG) as a PNG blob for "Kaydet" (Davet Merkezi, Davet merdiveni). */
export function svgToPng(svg, size = 512) {
  return new Promise((resolve, reject) => {
    try {
      const blob = new Blob([svg], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = size;
        c.height = size;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, 0, 0, size, size);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error("png"))), "image/png");
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("svg"));
      };
      img.src = url;
    } catch (err) {
      reject(err);
    }
  });
}
