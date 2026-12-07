import type { Config } from 'tailwindcss'

/**
 * docs/DESIGN.md 6장 디자인 토큰. 이름은 역할 이름 그대로 둔다(다크 모드는 다음 버전).
 * 예: bg-bg, bg-surface, border-border, text-text, text-text-muted, bg-primary, hover:bg-primary-hover
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#FFFFFF',
        surface: '#F4F4F5',
        border: '#E4E4E7',
        text: {
          DEFAULT: '#18181B',
          muted: '#52525B',
          subtle: '#71717A',
        },
        primary: {
          DEFAULT: '#2F5BD3',
          hover: '#2549B0',
          soft: '#EEF2FF',
        },
        success: { DEFAULT: '#15803D', soft: '#F0FDF4' },
        danger: { DEFAULT: '#B91C1C', soft: '#FEF2F2' },
        warning: { DEFAULT: '#92400E', soft: '#FFFBEB' },
        info: { soft: '#EEF2FF' },
      },
      fontFamily: {
        sans: [
          '"Pretendard Variable"',
          '-apple-system',
          '"Apple SD Gothic Neo"',
          '"Malgun Gothic"',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono"',
          '"D2Coding"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'monospace',
        ],
      },
      fontSize: {
        display: ['40px', { lineHeight: '48px', fontWeight: '700' }],
        title: ['22px', { lineHeight: '30px', fontWeight: '700' }],
        heading: ['18px', { lineHeight: '26px', fontWeight: '600' }],
        body: ['16px', { lineHeight: '26px', fontWeight: '400' }],
        small: ['14px', { lineHeight: '20px', fontWeight: '400' }],
        caption: ['12px', { lineHeight: '16px', fontWeight: '500' }],
        code: ['14px', { lineHeight: '22px', fontWeight: '400' }],
        'code-inline': ['13px', { lineHeight: '20px' }],
      },
      borderRadius: {
        control: '8px', // 입력·버튼·보기
        card: '12px', // 카드·모달
      },
      boxShadow: {
        float: '0 4px 16px rgba(0,0,0,.12)', // 새 노트 버튼, 모달, 토스트
      },
      spacing: {
        topbar: '56px',
        bottombar: '72px',
        'bottom-gap': '96px', // 하단 바가 있는 화면의 본문 아래 여백
        touch: '44px',
        tap: '48px',
      },
      maxWidth: {
        content: '720px', // 목록·작성·상세 본문
        side: '320px', // 상세 사이드
        narrow: '640px', // 퀴즈·결과
        detail: '1072px', // 720 + 32 + 320
      },
      width: {
        side: '320px',
      },
      screens: {
        // DESIGN 5장: 휴대폰 ~767, 태블릿 768~1023, PC 1024~
        tablet: '768px',
        pc: '1024px',
      },
    },
  },
  plugins: [],
} satisfies Config
