// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { ButtonDropdownProps } from "@cloudscape-design/components/button-dropdown";
import TopNavigation, {
  TopNavigationProps,
} from "@cloudscape-design/components/top-navigation";
import { Density, Mode } from "@cloudscape-design/global-styles";
import { FC, useMemo } from "react";

import { useAppContext } from "@amzn/innovation-sandbox-frontend/components/AppContext/context";
import {
  getHighestRoleLabel,
  getRoleLabel,
} from "@amzn/innovation-sandbox-frontend/helpers/role-labels";
import {
  getHighestRole,
  getUserEmail,
  getUserLabel,
  type IsbRole,
  IsbRoleSchema,
  type IsbUser,
} from "@amzn/innovation-sandbox-shared/utils/auth-utils";

const VIEW_AS_ITEM_PREFIX = "view-as.";

export interface NavHeaderProps {
  title: string;
  logo?: string;
  href?: string;
  /** The user as the app treats them: while acting as a lower role, `roles` holds only that role. */
  user?: IsbUser;
  /** Roles the user can act as, highest first. The menu offers them when there are two or more. */
  availableRoles?: readonly IsbRole[];
  /** Set while the user acts as a role below their own. */
  actingRole?: IsbRole;
  onActAs?: (role: IsbRole) => void;
  onExit?: () => void;
}

export const NavHeader: FC<NavHeaderProps> = ({
  title,
  href = "/",
  logo,
  user,
  availableRoles = [],
  actingRole,
  onActAs,
  onExit,
}) => {
  const { theme, density, setTheme, setDensity } = useAppContext();

  const utilities: TopNavigationProps.Utility[] = useMemo(() => {
    const menu: TopNavigationProps.Utility[] = [
      {
        type: "menu-dropdown",
        iconName: "settings",
        ariaLabel: "Settings",
        items: [
          {
            id: "theme",
            text: "Theme",
            itemType: "group",
            items: [
              {
                id: "theme.light",
                text: "Light",
                itemType: "checkbox",
                checked: theme === Mode.Light,
              },
              {
                id: "theme.dark",
                text: "Dark",
                itemType: "checkbox",
                checked: theme === Mode.Dark,
              },
            ],
          },
          {
            id: "density",
            text: "Density",
            items: [
              {
                id: "density.comfortable",
                text: "Comfortable",
                itemType: "checkbox",
                checked: density === Density.Comfortable,
              },
              {
                id: "density.compact",
                text: "Compact",
                itemType: "checkbox",
                checked: density === Density.Compact,
              },
            ],
          },
        ],
        onItemClick: (e) => {
          switch (e.detail.id) {
            case "theme.light":
              setTheme(Mode.Light);
              break;
            case "theme.dark":
              setTheme(Mode.Dark);
              break;
            case "density.comfortable":
              setDensity(Density.Comfortable);
              break;
            case "density.compact":
              setDensity(Density.Compact);
              break;
            default:
              break;
          }
        },
      },
    ];

    if (user) {
      const email = getUserEmail(user);
      const roleLabel = getHighestRoleLabel(user.roles);
      const currentRole = getHighestRole(user.roles);
      const roleText = actingRole ? `${roleLabel} (viewing as)` : roleLabel;
      const items: ButtonDropdownProps.ItemOrGroup[] = [];
      if (onActAs && availableRoles.length > 1) {
        items.push({
          id: "view-as",
          text: "View as",
          itemType: "group",
          items: availableRoles.map((role) => ({
            id: `${VIEW_AS_ITEM_PREFIX}${role}`,
            text: getRoleLabel(role),
            itemType: "checkbox",
            checked: role === currentRole,
          })),
        });
      }
      items.push({ id: "exit", text: "Exit" });
      menu.push({
        type: "menu-dropdown",
        text: getUserLabel(user),
        description: roleText ? `${email} · ${roleText}` : email,
        iconName: "user-profile",
        items,
        onItemClick: (e) => {
          if (e.detail.id === "exit") {
            onExit?.();
            return;
          }
          const role = IsbRoleSchema.safeParse(
            e.detail.id.slice(VIEW_AS_ITEM_PREFIX.length),
          );
          if (
            e.detail.id.startsWith(VIEW_AS_ITEM_PREFIX) &&
            role.success &&
            role.data !== currentRole
          ) {
            onActAs?.(role.data);
          }
        },
      });
    }

    return menu;
  }, [
    theme,
    density,
    setDensity,
    setTheme,
    user,
    availableRoles,
    actingRole,
    onActAs,
    onExit,
  ]);

  const topNavLogo = logo ? { src: logo, alt: title } : undefined;

  return (
    <TopNavigation
      utilities={utilities}
      i18nStrings={{
        overflowMenuTitleText: title,
        overflowMenuTriggerText: title,
      }}
      identity={{
        title: title,
        href: href,
        logo: topNavLogo,
      }}
    />
  );
};
