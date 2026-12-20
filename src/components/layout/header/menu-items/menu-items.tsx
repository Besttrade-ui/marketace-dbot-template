// ========================================
// MENU ITEMS PLACEHOLDER FOR WHITE-LABELING
// ========================================
//
// This component has been simplified for white-labeling.
// Third-party developers can add custom menu items here.
//
// EXAMPLE USAGE:
// --------------
// import { observer } from 'mobx-react-lite';
// import { useStore } from '@/hooks/useStore';
// import { useTranslations } from '@deriv-com/translations';
// import { MenuItem, Text } from '@deriv-com/ui';
//
// export const MenuItems = observer(() => {
//     const { localize } = useTranslations();
//     const store = useStore();
//     const is_logged_in = store?.client?.is_logged_in ?? false;
//
//     if (!is_logged_in) return null;
//
//     return (
//         <>
//             <MenuItem
//                 as='a'
//                 className='app-header__menu'
//                 href='/your-page'
//                 leftComponent={YourIcon}
//             >
//                 <Text>{localize('Your Menu Item')}</Text>
//             </MenuItem>
//         </>
//     );
// });
//
// For mobile menu items, see:
// src/components/layout/header/mobile-menu/use-mobile-menu-config.tsx

import { observer } from 'mobx-react-lite';
import { MenuItem, Text } from '@deriv-com/ui';
import { useTranslations } from '@deriv-com/translations';
import { isPreviewMode, PREVIEW_BASE_PATH } from '@/utils/is-preview-mode';

export const MenuItems = observer(() => {
    const { localize } = useTranslations();
    const dtraderPath = isPreviewMode() ? `${PREVIEW_BASE_PATH}/manual-trade` : '/manual-trade';

    return (
        <MenuItem
            as='a'
            className='app-header__menu'
            href={dtraderPath}
            leftComponent={<span aria-hidden='true' className='marketace-dtrader-menu-mark'>↗</span>}
        >
            <Text>{localize('DTrader preview')}</Text>
        </MenuItem>
    );
});

export const TradershubLink = observer(() => {
    // No default Traders Hub link - add your custom navigation here if needed
    return null;
});

// Create a namespace for MenuItems to include TradershubLink
type MenuItemsType = typeof MenuItems & {
    TradershubLink: typeof TradershubLink;
};

// Assign TradershubLink to MenuItems
(MenuItems as MenuItemsType).TradershubLink = TradershubLink;

export default MenuItems as MenuItemsType;
// [/AI]
