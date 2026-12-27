/** מי שביקש פחות תנועה — נבדק ברגע השימוש, כי ההגדרה יכולה להשתנות באמצע ביקור. */
export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
