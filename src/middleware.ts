import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const cookie = request.cookies.get('sessao_usuario')

  // contador.phonecenter.tech é o mesmo painel, só que abre direto na aba Contador.
  if (pathname === '/' && /^contador\./i.test(request.headers.get('x-forwarded-host') || request.headers.get('host') || '')) {
    return NextResponse.redirect(new URL('/contador', request.url))
  }

  // Rotas públicas (sem autenticação)
  const publicRoutes = ['/login', '/download', '/assinar', '/api/auth/', '/avaliar', '/upgrade', '/coleta', '/motoboy', '/entrega', '/confirmar-entrega', '/api/motoboy/auth', '/api/motoboy/entrega', '/api/motoboy/confirmar', '/api/motoboy/painel', '/api/endereco/sugestoes', '/recibo', '/comparar', '/bio', '/proposta', '/crm-sidebar', '/privacidade', '/termos', '/exclusao-dados', '/sobre', '/empresa', '/mcp', '/mcp-oauth', '/.well-known']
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
