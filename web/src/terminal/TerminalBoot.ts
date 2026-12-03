export const SOFTLAB_ASCII_LOGO: readonly string[] = [
  '███████╗ ██████╗ ███████╗████████╗██╗      █████╗ ██████╗ ',
  '██╔════╝██╔═══██╗██╔════╝╚══██╔══╝██║     ██╔══██╗██╔══██╗',
  '███████╗██║   ██║█████╗     ██║   ██║     ███████║██████╔╝',
  '╚════██║██║   ██║██╔══╝     ██║   ██║     ██╔══██║██╔══██╗',
  '███████║╚██████╔╝██║        ██║   ███████╗██║  ██║██████╔╝',
  '╚══════╝ ╚═════╝ ╚═╝        ╚═╝   ╚══════╝╚═╝  ╚═╝╚═════╝ ',
]

// Compact staggered boot delays (~560ms total) so initial startup feels crisp and responsive.
export const BOOT_STEP_DELAYS_MS: readonly number[] = [
  40, 100, 170, 240, 300, 350, 410, 460, 510, 560,
]
