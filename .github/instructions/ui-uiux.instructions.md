---
applyTo: "src/**/*.tsx,src/**/*.css"
---

# AniGuessr UI/UX conventions

- Use semantic CSS custom properties for colors, spacing, type, and states instead of ad hoc literals; preserve clear status distinctions such as success, warning, error, and neutral.
- Keep interactive controls at least `44px` in both dimensions, provide a visible `:focus-visible` treatment, and prefer native HTML elements and accurate ARIA semantics over click handlers on generic containers.
- Design for narrow screens and support reduced motion with `@media (prefers-reduced-motion: reduce)`; do not use emoji or Unicode symbols as structural UI icons—use the project’s icon assets/components with accessible labels.

```css
:root {
  --color-status-success: #2f855a;
  --space-control-min: 44px;
}

.control {
  min-width: var(--space-control-min);
  min-height: var(--space-control-min);
}

.control:focus-visible {
  outline: 3px solid var(--color-focus);
  outline-offset: 2px;
}
```
