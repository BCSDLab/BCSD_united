declare module 'virtual:koin-design-tokens' {
  export interface DesignToken {
    name: string;
    kind: string;
    value: string;
  }

  const tokens: readonly DesignToken[];
  export default tokens;
}
