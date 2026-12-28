import type { Plugin } from 'postcss'

/** What a rule that brings something up under the mouse is made of: a finger still gets it, with its first tap. */
const REVEALS = new Set(['opacity', 'pointer-events', 'transition-delay'])

/** `:hover` alone decides: not one of several ways in (`:is(:hover, :focus-within)`), nor its absence. */
const isLook = (selector: string): boolean => selector.includes(':hover') && !/:focus|:has\(|:not\([^)]*:hover/.test(selector)

/**
 * A finger leaves `:hover` on the last thing it touched, so a button stays lit long after the tap. Every look that a
 * resting mouse gives is kept to the devices with one, here for all stylesheets: a new rule needs nothing.
 */
export const hoverNeedsMouse = (): Plugin => ({
  postcssPlugin: 'hover-needs-mouse',
  Once(root, { AtRule }) {
    root.walkRules(/:hover/, (rule) => {
      if (rule.parent?.type === 'atrule' && 'params' in rule.parent && /hover/.test(String(rule.parent.params))) return
      if (rule.every((node) => node.type !== 'decl' || REVEALS.has(node.prop))) return
      const looks = rule.selectors.filter(isLook)
      if (looks.length === 0) return
      const rest = rule.selectors.filter((selector) => !isLook(selector))
      rule.after(new AtRule({ name: 'media', params: '(any-hover: hover)', nodes: [rule.clone({ selectors: looks })] }))
      if (rest.length > 0) rule.selectors = rest
      else rule.remove()
    })
  },
})
