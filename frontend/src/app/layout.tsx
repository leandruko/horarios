import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Generador de Horarios Escolares con Co-Docencia PIE',
  description: 'Sistema MVP para generación automática de horarios escolares con Google OR-Tools CP-SAT y gestión de Co-Docencia PIE.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body className="antialiased font-sans text-slate-900 bg-slate-100/70">
        {children}
      </body>
    </html>
  );
}
