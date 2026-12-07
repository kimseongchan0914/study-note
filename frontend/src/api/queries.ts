import { QueryClient, queryOptions } from '@tanstack/react-query'
import { api, apiRequest, isApiError } from './client'
import type {
  AiUsage,
  Attempt,
  Me,
  NoteDetail,
  NoteListParams,
  NoteListResponse,
  QuizView,
  TagListResponse,
} from './types'

/**
 * 쿼리 키 규칙(ISSUE-GUIDES #6). 키를 직접 쓰지 말고 이 객체로만 만든다.
 * 무효화 예: queryClient.invalidateQueries({ queryKey: queryKeys.notesAll })
 */
export const queryKeys = {
  me: ['me'] as const,
  notesAll: ['notes'] as const,
  notes: (params: { tag?: string; page?: number }) =>
    ['notes', { tag: params.tag ?? null, page: params.page ?? 0 }] as const,
  note: (id: number) => ['note', id] as const,
  quiz: (noteId: number) => ['quiz', noteId] as const,
  tags: ['tags'] as const,
  aiUsage: ['aiUsage'] as const,
  attempt: (id: number) => ['attempt', id] as const,
}

function toQuery(params: NoteListParams): string {
  const q = new URLSearchParams()
  if (params.tag) q.set('tag', params.tag)
  if (params.page !== undefined) q.set('page', String(params.page))
  if (params.size !== undefined) q.set('size', String(params.size))
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const queries = {
  /** 로그인 확인 + CSRF 쿠키 받기(API.md §2). 401이어도 client가 리다이렉트하지 않는다(RequireAuth가 처리). */
  me: () =>
    queryOptions({
      queryKey: queryKeys.me,
      queryFn: ({ signal }) => apiRequest<Me>('/auth/me', { signal, redirectOnUnauthenticated: false }),
    }),
  notes: (params: NoteListParams = {}) =>
    queryOptions({
      queryKey: queryKeys.notes(params),
      queryFn: ({ signal }) => api.get<NoteListResponse>(`/notes${toQuery(params)}`, signal),
    }),
  note: (id: number) =>
    queryOptions({ queryKey: queryKeys.note(id), queryFn: ({ signal }) => api.get<NoteDetail>(`/notes/${id}`, signal) }),
  quiz: (noteId: number) =>
    queryOptions({
      queryKey: queryKeys.quiz(noteId),
      queryFn: ({ signal }) => api.get<QuizView>(`/notes/${noteId}/quiz`, signal),
    }),
  tags: () => queryOptions({ queryKey: queryKeys.tags, queryFn: ({ signal }) => api.get<TagListResponse>('/tags', signal) }),
  aiUsage: () =>
    queryOptions({ queryKey: queryKeys.aiUsage, queryFn: ({ signal }) => api.get<AiUsage>('/ai/usage', signal) }),
  attempt: (id: number) =>
    queryOptions({ queryKey: queryKeys.attempt(id), queryFn: ({ signal }) => api.get<Attempt>(`/attempts/${id}`, signal) }),
}

/** 4xx는 다시 시도해도 결과가 같으므로 재시도하지 않는다. 네트워크·5xx는 2번까지. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (isApiError(error) && error.status >= 400 && error.status < 500) return false
  return failureCount < 2
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, refetchOnWindowFocus: false, staleTime: 10_000 },
      mutations: { retry: false },
    },
  })
}
