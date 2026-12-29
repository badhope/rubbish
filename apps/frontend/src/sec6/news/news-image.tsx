import { type ComponentPropsWithoutRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { useNear } from '@/sec6/use-near'
import { isLocalCover } from './story'

type Props = Omit<ComponentPropsWithoutRef<'img'>, 'src'> & { src: string; alt: string }

export function NewsImage({ src, alt, ...props }: Props) {
  if (/^\/api\/(studio\/)?news\/[a-z0-9-]+\/cover\?v=\d+$/.test(src)) {
    return <ProtectedCover src={src} alt={alt} {...props} />
  }
  return <img {...props} src={isLocalCover(src) ? src : undefined} alt={alt} />
}

/** An img request would miss the access token. Keep the site's existing reading gate and data: CSP. */
function ProtectedCover({ src, alt, ...props }: Props) {
  const version = useAuthStore((s) => s.sessionVersion)
  const { ref, near } = useNear<HTMLImageElement>()
  const { data } = useQuery({
    queryKey: ['news-cover', version, src],
    enabled: near, gcTime: 0, staleTime: Infinity, retry: 1,
    queryFn: async ({ signal }) => {
      const res = await api.get<Blob>(src.slice(4), {
        signal, responseType: 'blob', _sessionVersion: version, handleErrorInForm: true,
        suppressProblemStatuses: [403, 404],
      })
      if (!['image/webp', 'image/jpeg'].includes(res.data.type)) throw new Error('Unexpected news cover')
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(res.data)
      })
    },
  })
  return <img {...props} ref={ref} src={data} alt={alt} />
}
