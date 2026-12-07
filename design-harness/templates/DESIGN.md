---
version: alpha
name: Example Product
description: A compact example that satisfies the DESIGN.md token schema.
colors:
  primary: "#1A1C1E"
  secondary: "#6C7278"
  accent: "#B8422E"
  surface: "#FFFFFF"
  on-primary: "#FFFFFF"
typography:
  display:
    fontFamily: Public Sans
    fontSize: 48px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.02em
  body:
    fontFamily: Public Sans
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
rounded:
  sm: 4px
  md: 8px
  lg: 16px
  full: 9999px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
  button-destructive:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
---

# Example Product

## Overview

Example Product is a neutral, high-contrast interface for dense operational
tools. The design system favors legibility, restrained color and a clear
hierarchy over decoration.

## Colors

- **Primary** (`primary`) is the single action color. Do not use it for large
  surfaces.
- **Secondary** (`secondary`) carries supporting text and icons.
- **Accent** (`accent`) marks destructive or attention states.
- **Surface** (`surface`) is the default page and card background.

## Typography

`display` is reserved for page titles. `body` is the default for prose,
controls and tables. Keep line length near 70 characters.

## Layout

Use the spacing scale only: `xs` for icon gaps, `sm` for control padding, `md`
for component gaps, `lg` for section padding and `xl` for page rhythm.

## Elevation & Depth

Prefer borders and background contrast over shadows. A shadow is allowed only
for floating overlays such as menus and dialogs.

## Shapes

Controls use `rounded.sm`; cards use `rounded.lg`; pills and avatars use
`rounded.full`. Do not mix radii within the same component.

## Components

- `button-primary`: primary action, one per view.
- `card`: grouped content with a surface background and no shadow.

## Do's and Don'ts

- Do reference tokens instead of literal hex values.
- Do keep one primary action per view.
- Don't introduce a new color outside the token set.
- Don't use `display` for body copy.
