<script lang="ts" setup>
import { axiosInstance } from "@halo-dev/api-client";
import { Toast, VButton, VModal, VSpace } from "@halo-dev/components";
import { computed, ref, useTemplateRef } from "vue";

interface ImportSiteRow {
  name?: string;
  title?: string;
  url?: string;
  desc?: string;
  description?: string;
  icon?: string;
  cat?: string;
  category?: string;
  group?: string;
  groupName?: string;
}

const props = defineProps<{
  defaultGroup?: string;
}>();

const emit = defineEmits<{
  (event: "close"): void;
  (event: "imported"): void;
}>();

const modal = useTemplateRef<InstanceType<typeof VModal> | null>("modal");
const jsonText = ref("");
const skipDuplicates = ref(true);
const importing = ref(false);
const importingBuiltin = ref(false);
const draggingFile = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);

const EXAMPLE_JSON = `[
  {
    "name": "GitHub",
    "url": "https://github.com",
    "desc": "全球最大的代码托管与协作平台",
    "cat": "开发工具",
    "icon": "https://github.com/favicon.ico"
  },
  {
    "name": "Halo 官网",
    "url": "https://www.halo.run",
    "desc": "强大易用的开源建站工具",
    "cat": "常用工具"
  }
]`;

const parsedPreview = computed(() => {
  const raw = jsonText.value.trim();
  if (!raw) {
    return { items: [] as ImportSiteRow[], categories: [] as string[], error: "" };
  }
  try {
    const parsed = JSON.parse(raw);
    let list: unknown[] = [];
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.items)) list = obj.items;
      else if (Array.isArray(obj.sites)) list = obj.sites;
      else if (Array.isArray(obj.links)) list = obj.links;
    }
    if (!list.length) {
      return {
        items: [] as ImportSiteRow[],
        categories: [] as string[],
        error: "未识别到站点数组（支持顶层数组或包含 items / sites / links 字段的对象）",
      };
    }
    const items = list.filter((item): item is ImportSiteRow => {
      if (!item || typeof item !== "object") return false;
      const r = item as ImportSiteRow;
      return Boolean((r.name || r.title) && r.url);
    });
    const catSet = new Set<string>();
    items.forEach((it) => {
      const c = (it.cat || it.category || it.group || it.groupName || "").trim();
      if (c) catSet.add(c);
    });
    return {
      items,
      categories: Array.from(catSet),
      error: items.length ? "" : "每条记录至少需包含 name 和 url 字段",
    };
  } catch {
    return {
      items: [] as ImportSiteRow[],
      categories: [] as string[],
      error: "JSON 格式解析失败，请检查语法（引号、逗号或括号）",
    };
  }
});

const readJsonFile = async (file?: File) => {
  if (!file) return;
  try {
    jsonText.value = await file.text();
  } catch {
    Toast.error("读取文件失败");
  }
};

const handleFileSelect = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  await readJsonFile(input.files?.[0]);
  input.value = "";
};

const handleDrop = async (event: DragEvent) => {
  draggingFile.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (file) {
    await readJsonFile(file);
  }
};

const handleImportJson = async () => {
  if (!parsedPreview.value.items.length || parsedPreview.value.error) {
    Toast.warning(parsedPreview.value.error || "请先上传或粘贴有效的 JSON 数据");
    return;
  }
  importing.value = true;
  try {
    const { data } = await axiosInstance.post(
      "/apis/api.zenNavigator.lik.cc/v1alpha1/navsites-import",
      {
        items: parsedPreview.value.items,
        defaultGroupName: props.defaultGroup || "",
        skipDuplicates: skipDuplicates.value,
      }
    );
    Toast.success(
      `导入成功：新增 ${data.imported ?? 0} 个站点` +
        (data.createdGroups ? `、自动建组 ${data.createdGroups} 个` : "") +
        (data.skipped ? `、跳过重复 ${data.skipped} 个` : "")
    );
    emit("imported");
    modal.value?.close();
  } catch (e) {
    console.error(e);
    Toast.error("导入失败，请检查权限或数据格式");
  } finally {
    importing.value = false;
  }
};

const handleImportBuiltin = async () => {
  importingBuiltin.value = true;
  try {
    const { data } = await axiosInstance.post(
      "/apis/api.zenNavigator.lik.cc/v1alpha1/navsites-import",
      { builtin: true, skipDuplicates: true }
    );
    Toast.success(
      `内置精选站库导入完成：新增 ${data.imported ?? 0} 个站点` +
        (data.createdGroups ? `、新建 ${data.createdGroups} 个分组` : "") +
        (data.skipped ? `、跳过重复 ${data.skipped} 个` : "")
    );
    emit("imported");
    modal.value?.close();
  } catch (e) {
    console.error(e);
    Toast.error("导入内置站库失败");
  } finally {
    importingBuiltin.value = false;
  }
};
</script>

<template>
  <VModal ref="modal" title="JSON 批量导入站点" :width="720" @close="emit('close')">
    <div data-zen-navigator-ui class=":uno: zn-imp">
      <div
        class=":uno: zn-imp-drop"
        :class="{ ':uno: is-drag': draggingFile }"
        @dragover.prevent="draggingFile = true"
        @dragleave.prevent="draggingFile = false"
        @drop.prevent="handleDrop"
      >
        <input
          ref="fileInputRef"
          type="file"
          accept=".json,application/json"
          class=":uno: hidden"
          @change="handleFileSelect"
        />
        <div class=":uno: zn-imp-drop-copy">
          <strong>拖拽 .json 文件到此处，或在下方直接粘贴 JSON</strong>
          <span>兼容 <code>name / url / desc / icon / cat</code> 字段，不存在的分组将自动创建</span>
        </div>
        <div class=":uno: zn-imp-drop-acts">
          <VButton size="xs" @click="fileInputRef?.click()">选择文件</VButton>
          <VButton size="xs" @click="jsonText = EXAMPLE_JSON">示例模板</VButton>
          <VButton
            size="xs"
            color="neutral"
            variant="solid"
            :loading="importingBuiltin"
            @click="handleImportBuiltin"
          >
            一键导入内置 90+ 精选库
          </VButton>
        </div>
      </div>

      <textarea
        v-model="jsonText"
        rows="9"
        spellcheck="false"
        placeholder='[{"name":"GitHub","url":"https://github.com","desc":"代码托管","cat":"开发"}]'
        class=":uno: zn-imp-editor"
      />

      <div class=":uno: zn-imp-bar">
        <label class=":uno: zn-imp-check">
          <input v-model="skipDuplicates" type="checkbox" />
          <span>跳过已存在的重复网址（按归一化 URL 去重）</span>
        </label>
        <div class=":uno: zn-imp-status">
          <span v-if="parsedPreview.error" class=":uno: is-err">{{ parsedPreview.error }}</span>
          <span v-else-if="parsedPreview.items.length" class=":uno: is-ok">
            已解析 {{ parsedPreview.items.length }} 个站点 · {{ parsedPreview.categories.length || 1 }} 个分类
          </span>
        </div>
      </div>

      <!-- 实时解析预览表 -->
      <div v-if="parsedPreview.items.length && !parsedPreview.error" class=":uno: zn-imp-preview">
        <table>
          <thead>
            <tr>
              <th>名称</th>
              <th>网址</th>
              <th>分类</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, idx) in parsedPreview.items.slice(0, 5)" :key="idx">
              <td>{{ item.name || item.title }}</td>
              <td class=":uno: zn-imp-url">{{ item.url }}</td>
              <td>
                <span class=":uno: zn-imp-cat">{{ item.cat || item.category || item.group || "当前分组" }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="parsedPreview.items.length > 5" class=":uno: zn-imp-more">
          以及其余 {{ parsedPreview.items.length - 5 }} 个站点…
        </div>
      </div>
    </div>

    <template #footer>
      <VSpace>
        <VButton
          color="neutral"
          variant="solid"
          :loading="importing"
          :disabled="!parsedPreview.items.length || !!parsedPreview.error"
          @click="handleImportJson"
        >
          导入 {{ parsedPreview.items.length || "" }} 个站点
        </VButton>
        <VButton @click="modal?.close()">取消</VButton>
      </VSpace>
    </template>
  </VModal>
</template>

<style scoped>
@layer halo-plugins.ZenNavigator {
  .zn-imp {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .zn-imp-drop {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border: 1px dashed var(--ui-color-border-strong);
    border-radius: var(--ui-radius-lg);
    background: var(--ui-color-surface-subtle);
    transition: border-color 0.15s ease, background-color 0.15s ease;
  }
  .zn-imp-drop.is-drag {
    border-color: var(--ui-color-primary);
    background: var(--ui-color-primary-soft);
  }
  .zn-imp-drop-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .zn-imp-drop-copy strong {
    font-size: 13px;
    color: var(--ui-color-foreground);
  }
  .zn-imp-drop-copy span {
    font-size: 12px;
    color: var(--ui-color-foreground-muted);
  }
  .zn-imp-drop-copy code {
    font-family: var(--ui-font-mono);
    font-size: 11px;
    padding: 1px 4px;
    border-radius: var(--ui-radius-sm);
    background: var(--ui-color-surface-muted);
    color: var(--ui-color-foreground-secondary);
  }
  .zn-imp-drop-acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .zn-imp-editor {
    width: 100%;
    box-sizing: border-box;
    padding: 10px 12px;
    border: 1px solid var(--ui-color-input);
    border-radius: var(--ui-radius-lg);
    font-family: var(--ui-font-mono);
    font-size: 12px;
    line-height: 1.55;
    color: var(--ui-color-foreground);
    background: var(--ui-color-surface);
    outline: none;
    resize: vertical;
  }
  .zn-imp-editor:focus {
    border-color: var(--ui-color-ring);
    box-shadow: 0 0 0 var(--ui-focus-ring-width) var(--ui-color-primary-soft);
  }
  .zn-imp-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .zn-imp-check {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 12.5px;
    color: var(--ui-color-foreground-secondary);
    cursor: pointer;
  }
  .zn-imp-status {
    font-size: 12px;
    font-weight: 500;
  }
  .zn-imp-status .is-err {
    color: var(--ui-color-danger-strong);
  }
  .zn-imp-status .is-ok {
    color: var(--ui-color-success-strong);
  }
  .zn-imp-preview {
    border: 1px solid var(--ui-color-border);
    border-radius: var(--ui-radius-lg);
    overflow: hidden;
    background: var(--ui-color-surface);
  }
  .zn-imp-preview table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .zn-imp-preview th {
    text-align: left;
    padding: 7px 10px;
    background: var(--ui-color-surface-subtle);
    color: var(--ui-color-foreground-muted);
    font-weight: 600;
    border-bottom: 1px solid var(--ui-color-border);
  }
  .zn-imp-preview td {
    padding: 7px 10px;
    border-bottom: 1px solid var(--ui-color-border);
    color: var(--ui-color-foreground);
  }
  .zn-imp-preview tr:last-child td {
    border-bottom: 0;
  }
  .zn-imp-url {
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ui-color-link);
  }
  .zn-imp-cat {
    display: inline-block;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--ui-color-surface-muted);
    color: var(--ui-color-foreground-secondary);
    font-size: 11px;
  }
  .zn-imp-more {
    padding: 6px 10px;
    background: var(--ui-color-surface-subtle);
    color: var(--ui-color-foreground-muted);
    font-size: 11.5px;
    text-align: center;
    border-top: 1px solid var(--ui-color-border);
  }
}
</style>
