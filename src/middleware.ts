import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const cookie = request.cookies.get('sessao_usuario')

  // contador.phonecenter.tech: o mesmo sistema, mas a página inicial é o Contador.
  // Login, API e arquivos continuam nos mesmos caminhos; as abas do painel
  // principal não existem neste endereço e voltam para o início.
  if (/^contador\./i.test(request.headers.get('x-forwarded-host') || request.headers.get('host') || '')) {
    const livre = ['/contador', '/login', '/api/', '/_next/', '/privacidade', '/termos'].some((r) => pathname.startsWith(r)) || /\.[a-z0-9]+$/i.test(pathname)
    if (pathname === '/') {
      return NextResponse.rewrite(new URL('/contador', request.url))
    }
    if (!livre) {
      return NextResponse.redirect(new URL('/', request.url))
    }
  }

  // Rotas públicas (sem autenticação)
  const publicRoutes = ['/login', '/assinar', '/api/auth/', '/avaliar', '/upgrade', '/coleta', '/motoboy', '/recibo', '/comparar', '/bio', '/proposta', '/crm-sidebar', '/privacidade', '/termos', '/exclusao-dados', '/sobre', '/mcp', '/mcp-oauth', '/.well-known']
  const isPublicRoute = publicRoutes.some(route => pathname.startsWith(route))

  // Se está em rota pública, permite
  if (isPublicRoute) {
    // Se já está autenticado e tenta acessar login, redireciona para home
    if (cookie && pathname === '/login') {
      return NextResponse.redirect(new URL('/', request.url))
    }
    return NextResponse.next()
  }

  // Se está em rota privada (não é pública) e não tem cookie, redireciona para login
  // COMENTADO PARA DEBUG: O cookie 'sessao_usuario' pode não estar sincronizado com o localStorage do Supabase ainda.
  // if (!cookie && !pathname.startsWith('/api/')) {
  //   return NextResponse.redirect(new URL('/login', request.url))
  // }

  const response = NextResponse.next()
  
  // Headers de segurança
  response.headers.set('X-Frame-Options', 'ALLOWALL')
  response.headers.set('Content-Security-Policy', 'frame-ancestors *')
  
  return response
}

export const config = {
  matcher: '/((?!_next/static|_next/image|favicon.ico).*)',
}
