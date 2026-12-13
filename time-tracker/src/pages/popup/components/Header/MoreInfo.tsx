import { createTab } from '@api/chrome/tab'
import { Collection, MoreFilled } from '@element-plus/icons-vue'
import { GitHub } from '@pages/icons'
import { t } from '@popup/locale'
import { getChangeLogPage, SOURCE_CODE_PAGE } from '@util/constant/url'
import { ElDropdown, ElDropdownItem, ElDropdownMenu, ElIcon } from 'element-plus'
import type { FunctionalComponent } from 'vue'

const MoreInfo: FunctionalComponent = () => (
    <ElDropdown
        size="small"
        trigger="click"
        onCommand={command => {
            if (command === 'github') void createTab(SOURCE_CODE_PAGE)
            if (command === 'changelog') void createTab(getChangeLogPage())
        }}
        style={{ cursor: 'pointer' }}
        v-slots={{
            default: () => <ElIcon><MoreFilled /></ElIcon>,
            dropdown: () => (
                <ElDropdownMenu>
                    <ElDropdownItem command="github" icon={GitHub}>{t(msg => msg.base.sourceCode)}</ElDropdownItem>
                    <ElDropdownItem command="changelog" icon={Collection}>{t(msg => msg.base.changeLog)}</ElDropdownItem>
                </ElDropdownMenu>
            )
        }} />
)

export default MoreInfo
