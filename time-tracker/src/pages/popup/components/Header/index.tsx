import { createTab, listTabs, updateTab } from '@api/chrome/tab'
import { openStudio } from '@pages/open-studio'
import { House, Refresh, View } from "@element-plus/icons-vue"
import { Flex } from '@pages/components'
import { t } from '@popup/locale'
import { HEADER_OPTION_SLOT } from '@popup/slot'
import { IS_MOBILE } from "@util/constant/environment"
import { getAppPageUrl } from "@util/constant/url"
import { ElButton, ElLink, ElTooltip } from "element-plus"
import type { FunctionalComponent } from "vue"
import DarkSwitch from "./DarkSwitch"
import LangSelect from "./LangSelect"
import Logo from "./Logo"
import MoreInfo from './MoreInfo'

const openAppPage = async () => {
    const appPageUrl = getAppPageUrl()
    if (IS_MOBILE) return location.replace(appPageUrl)
    try {
        const tabs = await listTabs({ currentWindow: true })
        // If there are non-highlighted app page tab, jump to it
        const tabId2Jump = tabs.find(tab => !!tab.url?.startsWith(appPageUrl) && !tab.highlighted)?.id
        if (tabId2Jump) {
            await updateTab(tabId2Jump, { highlighted: true, active: true })
            return
        }
    } catch (ignored) {
    }
    // fall back to open new tab
    await createTab(appPageUrl)
}

const Header: FunctionalComponent<{}> = () => (
    <Flex justify="space-between" padding='0 10px' color='text-primary'>
        <Logo />
        <Flex gap={10}>
            <ElLink underline="never" onClick={openStudio} icon={House} style={{ gap: '3px' }}>
                打开自习室
            </ElLink>
            <ElLink underline="never" onClick={openAppPage} icon={View} style={{ gap: '3px' }}>
                {t(msg => msg.base.allFunction)}
            </ElLink>
            <Flex align="center" gap={8} fontSize={30}>
                <LangSelect />
                <DarkSwitch />
                <Flex id={HEADER_OPTION_SLOT} align='center' />
                <ElTooltip content={t(msg => msg.header.reloadExtension)} placement="bottom">
                    <ElButton
                        aria-label={t(msg => msg.header.reloadExtension)}
                        icon={Refresh}
                        text circle
                        style={{ width: '24px', height: '24px', fontSize: '18px', color: 'inherit' }}
                        onClick={() => chrome.runtime.reload()}
                    />
                </ElTooltip>
                <MoreInfo />
            </Flex>
        </Flex>
    </Flex>
)

export default Header