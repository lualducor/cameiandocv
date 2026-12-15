import "./page.css";

export const metadata = {
  title: "CareerCoach",
  description: "Puntaje gratis de 0 a 100 para tu hoja de vida, con mejoras concretas.",
};

export const viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CO">
      <body>{children}</body>
    </html>
  );
}
