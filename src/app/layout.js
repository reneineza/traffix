import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata = {
  title: {
    default: "Traffix — Transportation Engineering & Intelligence Platform",
    template: "%s · Traffix",
  },
  description:
    "Traffix is an integrated platform for transportation engineering studies: survey design, field data collection, data quality management, engineering analysis, GIS, scenario evaluation and technical reporting.",
  applicationName: "Traffix",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Traffix Field",
    statusBarStyle: "default",
  },
  formatDetection: {
    // Stop mobile browsers turning survey reference codes into phone links.
    telephone: false,
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  // Field forms must stay zoomable: a surveyor may need to enlarge a label in
  // bright sunlight, and locking zoom would fail WCAG 1.4.4.
  maximumScale: 5,
  themeColor: "#14243a",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
