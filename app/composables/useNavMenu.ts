// Whether the ESA menu (AppSidebar) is slid out on a small screen. Shared so a
// page's own ≡ button, like Team Formation's, can open it.
export const useNavMenu = () => useState('nav-menu-open', () => false)
