/* Konfigurasi tema Tailwind (Play CDN) — palet "cokelat" untuk seluruh halaman */
tailwind.config = {
  theme: {
    // Skala huruf diperbesar ±2px dari bawaan Tailwind agar nyaman dibaca
    // pengguna usia 35+: text-xs = 14px, text-sm = 16px, text-base = 17px.
    fontSize: {
      xs:   ["0.875rem", { lineHeight: "1.25rem" }],
      sm:   ["1rem", { lineHeight: "1.5rem" }],
      base: ["1.0625rem", { lineHeight: "1.625rem" }],
      lg:   ["1.1875rem", { lineHeight: "1.75rem" }],
      xl:   ["1.3125rem", { lineHeight: "1.875rem" }],
      "2xl": ["1.5rem", { lineHeight: "2rem" }],
      "3xl": ["1.875rem", { lineHeight: "2.25rem" }],
      "4xl": ["2.25rem", { lineHeight: "2.5rem" }],
    },
    extend: {
      colors: {
        brand: {
          50: "#fbf7f4", 100: "#f3e9e1", 200: "#e6d0c0", 300: "#d4b096", 400: "#bf8b69",
          500: "#a8704e", 600: "#8f5a3d", 700: "#744734", 800: "#5f3b2e", 900: "#4f3228",
        },
      },
      fontFamily: { sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"] },
    },
  },
};
