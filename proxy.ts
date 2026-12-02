import { NextResponse, type NextRequest } from "next/server";
import { sessionTokenFromHeader, verifySessionToken } from "@/lib/installation-auth";
import { isStaffWorkChatPath, workerHasModulePermission, workerModuleForPath } from "@/lib/worker-access";

function isApi(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

function isPublicAuthPath(pathname: string): boolean {
  return pathname === "/api/auth" || pathname === "/api/auth/recovery" || pathname === "/api/auth/reset"
    || pathname === "/api/auth/custom-modules";
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const session = verifySessionToken(sessionTokenFromHeader(request.headers.get("cookie")));

  if (!session) {
    if (pathname === "/login" || isPublicAuthPath(pathname)) return NextResponse.next();
    if (isApi(pathname)) {
      const response = NextResponse.json({ error: "Sign in with an active PIN to access this resource." }, { status: 401 });
      response.cookies.delete("installation_session");
      return response;
    }
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") loginUrl.searchParams.set("next", pathname);
    const response = NextResponse.redirect(loginUrl);
    response.cookies.delete("installation_session");
    return response;
  }

  if (session.role === "admin") {
    if (pathname === "/login") return NextResponse.redirect(new URL("/", request.url));
    return NextResponse.next();
  }

  if (session.role === "gsb_worker") {
    if (pathname === "/login") return NextResponse.redirect(new URL("/gsb-amc", request.url));
    if (pathname === "/api/global-search") return NextResponse.next();
    if (pathname === "/gsb-amc" || pathname.startsWith("/gsb-amc/")) return NextResponse.next();
    if (pathname === "/api/gsb-amc" || pathname.startsWith("/api/gsb-amc/")) return NextResponse.next();
    if (isPublicAuthPath(pathname)) return NextResponse.next();
    if (isApi(pathname)) return NextResponse.json({ error: "GSB worker access is limited to assigned GSB maintenance tasks." }, { status: 403 });
    return NextResponse.redirect(new URL("/gsb-amc", request.url));
  }

  if (session.role === "worker") {
    if (pathname === "/login") return NextResponse.redirect(new URL("/worker", request.url));
    if (pathname === "/worker" || pathname.startsWith("/worker/") || isPublicAuthPath(pathname)) return NextResponse.next();
    if (pathname === "/api/global-search") return NextResponse.next();
    if (isStaffWorkChatPath(pathname)) return NextResponse.next();
    const moduleId = workerModuleForPath(pathname);
    if (moduleId && workerHasModulePermission(session.permissions, moduleId)) return NextResponse.next();
    if (isApi(pathname)) return NextResponse.json({ error: "Your worker account does not have permission to access this module." }, { status: 403 });
    return NextResponse.redirect(new URL("/worker", request.url));
  }

  if (pathname === "/login") return NextResponse.redirect(new URL("/installations", request.url));
  if (pathname === "/installations" || pathname.startsWith("/installations/")) return NextResponse.next();
  if (pathname === "/api/installations" || pathname.startsWith("/api/installations/")) return NextResponse.next();
  if (pathname === "/site-survey" || pathname.startsWith("/site-survey/")) return NextResponse.next();
  if (pathname === "/api/site-survey" || pathname.startsWith("/api/site-survey/")) return NextResponse.next();
  if (pathname === "/api/global-search") return NextResponse.next();
  if (isPublicAuthPath(pathname)) return NextResponse.next();

  if (isApi(pathname)) return NextResponse.json({ error: "Field technician access is limited to installation and site survey records." }, { status: 403 });
  return NextResponse.redirect(new URL("/installations", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|favicon\\.ico$|sw\\.js$|manifest\\.json$|icon-[^/]+\\.png$|apple-touch-icon\\.png$).*)"],
};
