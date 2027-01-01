import * as React from "react"

const MOBILE_BREAKPOINT = 768

export function useIsMobile(breakpoint = MOBILE_BREAKPOINT) {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined)

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${breakpoint - 1}px)`)
    const onChange = () => {
      setIsMobile(window.innerWidth < breakpoint)
    }
    mql.addEventListener("change", onChange)
    setIsMobile(window.innerWidth < breakpoint)
    return () => mql.removeEventListener("change", onChange)
  }, [breakpoint])

  return !!isMobile
}

/** A short screen worked by touch: a phone on its side, which is wider than the breakpoint above. */
const SIDEWAYS_PHONE = "(max-height: 500px) and (pointer: coarse)"

/** True on a narrow screen, and on a phone held sideways. */
export function usePhone() {
  const narrow = useIsMobile()
  const [sideways, setSideways] = React.useState(false)

  React.useEffect(() => {
    const mql = window.matchMedia(SIDEWAYS_PHONE)
    const onChange = () => setSideways(mql.matches)
    mql.addEventListener("change", onChange)
    onChange()
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return narrow || sideways
}
