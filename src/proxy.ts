import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function proxy(req: NextRequest) {
  const token = await getToken({ req });

  const { pathname } = req.nextUrl;

  if (
    (pathname.startsWith("/dashboard") ||
      pathname.startsWith("/expenses") ||
      pathname.startsWith("/bills") ||
      pathname.startsWith("/import") ||
      pathname.startsWith("/savings")) &&
    !token
  ) {
    return NextResponse.redirect(new URL("/", req.url));
  }

  if (pathname === "/" && token) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/dashboard/:path*",
    "/expenses/:path*",
    "/bills/:path*",
    "/import/:path*",
    "/savings/:path*",
  ],
};
