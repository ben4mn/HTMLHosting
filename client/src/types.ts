export type Status = 'live' | 'expired' | 'archived'

export type Page = {
  slug: string
  url: string
  name: string
  description: string
  kind: 'html' | 'zip'
  fileCount: number
  size: number
  views: number
  createdAt: string
  updatedAt: string | null
  expiresAt: string | null
  status: Status
  passwordProtected: boolean
  allowStorage: boolean
  viaApi: boolean
}

export type Duration = '1day' | '7days' | '30days' | '6months' | 'permanent'

export type Me = { signedIn: boolean; signInUrl: string }

export type PagePatch = {
  slug?: string
  description?: string
  duration?: Duration
  password?: string | null
  allowStorage?: boolean
  archived?: boolean
}

/** What goes up: a chosen file, or HTML text. */
export type Content = { file: File } | { html: string }
