// Single source of truth for app paths. Names follow the redesign tabs
// (Home / Timetable / Class / Me), not the old screen names.
// Legacy paths stay as permanent redirects: the backend still writes
// "/dashboard", "/course" and "/studio" into notification links, push
// payloads and emails, and users have old bookmarks.
export const ROUTES = {
  welcome: '/welcome',
  auth: '/auth',
  onboarding: '/onboarding',
  persona: '/onboarding/persona',

  // Student tabs
  home: '/home',
  timetable: '/timetable',
  class: '/class',
  findCourses: '/courses/find',
  me: '/me',

  // Student content
  courses: '/courses',
  course: (code: string) => `/courses/${encodeURIComponent(code)}`,
  week: (code: string, week: number | string) => `/learn/${encodeURIComponent(code)}/week/${week}`,
  keywords: (code: string, week: number | string) => `/learn/${encodeURIComponent(code)}/week/${week}/keywords`,
  crossword: (code: string, week: number | string) => `/learn/${encodeURIComponent(code)}/week/${week}/crossword`,
  match: (code: string, week: number | string) => `/learn/${encodeURIComponent(code)}/week/${week}/match`,
  truefalse: (code: string, week: number | string) => `/learn/${encodeURIComponent(code)}/week/${week}/truefalse`,
  gapfill: (code: string, week: number | string) => `/learn/${encodeURIComponent(code)}/week/${week}/gapfill`,
  games: '/games',
  dailyWord: '/games/daily',
  liveWire: '/livewire',
  reportBug: '/report-bug',
  cgpa: '/cgpa-planner',
  notifications: '/notifications',

  // Author tabs (lecturer / contributor)
  studio: '/studio',
  studioPipeline: '/studio/pipeline',
  kit: (code: string) => `/studio/kit/${encodeURIComponent(code)}`,
  kitOutline: (code: string) => `/studio/kit/${encodeURIComponent(code)}/outline`,
  kitPaper: (code: string) => `/studio/kit/${encodeURIComponent(code)}/papers`,
  kitPack: (code: string, packId: string) => `/studio/kit/${encodeURIComponent(code)}/packs/${encodeURIComponent(packId)}`,
  pastQuestions: (code: string) => `/practice/past/${encodeURIComponent(code)}`,
  practiceHome: (code: string) => `/practice/${encodeURIComponent(code)}`,
  browse: '/browse',
  myClasses: '/my-classes',
  lecturer: '/lecturer',

  // Attendance, HOC, online class
  attendanceSetup: '/attendance/setup',
  attendancePass: '/attendance/pass',
  attendanceMine: '/attendance/my',
  scanner: '/attendance/scanner',
  hoc: '/hoc',
  hocRequest: '/hoc/request',
  classList: '/class-list',
  hocWelcome: '/hoc/welcome',
  hocRules: '/hoc/rules',
  contributorWelcome: '/contributor/welcome',
  hocRequests: '/hoc/requests',
  reports: '/reports',
  adminRoles: '/admin-roles',
  onlineClass: '/online-class',
  guide: '/guide',
  contributors: '/class/contributors',

  admin: '/admin',
  adminContent: '/admin/content',

  // Dev/QA index of every screen
  screens: '/screens',
} as const;

/** Old path -> new path. `:param` segments are carried over by <LegacyRedirect>. */
export const LEGACY_REDIRECTS: Record<string, string> = {
  '/dashboard': ROUTES.home,
  '/profile': ROUTES.me,
  '/course': ROUTES.courses,
  '/course/:courseCode': '/courses/:courseCode',
  '/explore': ROUTES.findCourses,
  '/classes': ROUTES.myClasses,
  '/lecturer/redesign': ROUTES.lecturer,
};
