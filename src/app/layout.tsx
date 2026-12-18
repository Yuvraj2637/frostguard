import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FrostGuard — Winter Heating & Energy Console",
  description:
    "Home heating bill analyzer, 7-day cold-weather demand forecast, and thermostat savings console built on AWS.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full flex flex-col bg-[#141415] text-[#ededed]">
        {children}
      </body>
    </html>
  );
}
