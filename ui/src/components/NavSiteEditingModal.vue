<script lang="ts" setup>
import type { NavGroup, NavSite } from "@/types";
import { submitForm } from "@formkit/core";
import { axiosInstance } from "@halo-dev/api-client";
import { Toast, VButton, VLoading, VModal, VSpace } from "@halo-dev/components";
import MdiWebRefresh from "~icons/mdi/web-refresh";
import { useMagicKeys } from "@vueuse/core";
import { cloneDeep } from "lodash-es";
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";

const props = withDefaults(
  defineProps<{
    site?: NavSite;
    group?: string;
    groups?: NavGroup[];
  }>(),
  {
    site: undefined,
    group: "",
    groups: () => [],
  }
);

const emit = defineEmits<{
  (event: "close"): void;
  (event: "saved", site: NavSite): void;
}>();

const initialFormState: NavSite = {
  metadata: {
    name: "",
    generateName: "navsite-",
  },
  spec: {
    name: "",
    url: "",
    icon: "",
    groupName: props.group || props.groups[0]?.metadata.name || "",
    description: "",
    priority: 0,
  },
  kind: "NavSite",
  apiVersion: "zenNavigator.lik.cc/v1alpha1",
};

const formState = ref<NavSite>(cloneDeep(initialFormState));
const isSubmitting = ref(false);
const loading = ref(false);
const iconBroken = ref(false);
const modal = useTemplateRef<InstanceType<typeof VModal> | null>("modal");

const isUpdateMode = computed(() => !!formState.value.metadata.creationTimestamp);
const isMac = /macintosh|mac os x/i.test(navigator.userAgent);
const modalTitle = computed(() => (isUpdateMode.value ? "编辑站点" : "新增站点"));

const groupOptions = computed(() =>
  (props.groups || []).map((g) => ({
    label: g.spec?.name || g.metadata.name,
    value: g.metadata.name,
  }))
);

const previewIcon = computed(() => {
  if (iconBroken.value) return "";
  const raw = formState.value.spec.icon?.trim();
  if (raw && !raw.startsWith("text:") && !raw.startsWith("ri-")) {
    return raw;
  }
  try {
    const u = new URL(formState.value.spec.url);
    return `${u.origin}/favicon.ico`;
  } catch {
    return "";
  }
});

const previewHost = computed(() => {
  try {
    return new URL(formState.value.spec.url).hostname;
  } catch {
    return formState.value.spec.url || "example.com";
  }
});

const previewLetter = computed(() => {
  const n = formState.value.spec.name?.trim();
  return n ? Array.from(n)[0].toUpperCase() : "N";
});

watch(
  () => [formState.value.spec.icon, formState.value.spec.url],
  () => {
    iconBroken.value = false;
  }
);

const handleGetLinkDetail = async () => {
  if (loading.value) return;
  const url = formState.value.spec?.url?.trim();
  if (!url) {
    Toast.warning("请先填写网站地址");
    return;
  }
  loading.value = true;
  try {
    const { data } = await axiosInstance.get(
      `/apis/api.zenNavigator.lik.cc/v1alpha1/link-detail`,
      { params: { url } }
    );
    if (data.title) formState.value.spec.name = data.title;
    if (data.icon) formState.value.spec.icon = data.icon;
    if (data.description) formState.value.spec.description = data.description;
    Toast.success("已自动获取站点标题、图标与简介");
  } catch (e) {
    console.error(e);
    Toast.error("自动获取失败，可手动填写");
  } finally {
    loading.value = false;
  }
};

const handleCreateOrUpdateSite = async () => {
  try {
    isSubmitting.value = true;
    if (isUpdateMode.value) {
      const { data } = await axiosInstance.put<NavSite>(
        `/apis/zenNavigator.lik.cc/v1alpha1/navsite/${formState.value.metadata.name}`,
        formState.value
      );
      emit("saved", data);
      Toast.success("站点已更新");
    } else {
      if (!formState.value.spec.groupName && props.group) {
        formState.value.spec.groupName = props.group;
      }
      const { data } = await axiosInstance.post<NavSite>(
        `/apis/zenNavigator.lik.cc/v1alpha1/navsite`,
        formState.value
      );
      emit("saved", data);
      Toast.success("站点已添加");
    }
    modal.value?.close();
  } catch (e) {
    console.error(e);
    Toast.error("保存失败，请检查分组与地址是否完整");
  } finally {
    isSubmitting.value = false;
  }
};

onMounted(() => {
  if (props.site) {
    formState.value = cloneDeep(props.site);
  } else if (props.group) {
    formState.value.spec.groupName = props.group;
  } else if (props.groups?.length) {
    formState.value.spec.groupName = props.groups[0].metadata.name;
  }
});

const { ControlLeft_Enter, Meta_Enter } = useMagicKeys();
watch(ControlLeft_Enter, (v) => {
  if (v && !isMac) submitForm("navsite-form");
});
watch(Meta_Enter, (v) => {
  if (v && isMac) submitForm("navsite-form");
});
</script>

<template>
  <VModal ref="modal" :width="600" :title="modalTitle" @close="emit('close')">
    <template #actions>
      <slot name="append-actions" />
    </template>

    <!-- 前台图标实时预览卡片 -->
    <div class="zn-edit-preview">
      <div class="zn-edit-tile">
        <img
          v-if="previewIcon"
          :src="previewIcon"
          alt=""
          referrerpolicy="no-referrer"
          @error="iconBroken = true"
        />
        <span v-else>{{ previewLetter }}</span>
      </div>
      <div class="zn-edit-meta">
        <div class="zn-edit-title">{{ formState.spec.name || "未命名站点" }}</div>
        <div class="zn-edit-url">{{ previewHost }}</div>
        <div v-if="formState.spec.description" class="zn-edit-desc">
          {{ formState.spec.description }}
        </div>
      </div>
    </div>

    <FormKit
      id="navsite-form"
      v-model="formState.spec"
      name="navsite-form"
      :actions="false"
      :config="{ validationVisibility: 'submit' }"
      :disabled="loading"
      type="form"
      @submit="handleCreateOrUpdateSite"
    >
      <FormKit
        type="url"
        name="url"
        validation="required"
        label="网站地址"
        placeholder="https://example.com"
        help="填写网址后可点击右侧刷新图标自动抓取标题、图标与简介"
      >
        <template #suffix>
          <div
            v-tooltip="{ content: '自动抓取标题、图标与简介' }"
            class=":uno: group h-full flex cursor-pointer items-center px-3 transition-all"
            @click="handleGetLinkDetail"
          >
            <VLoading v-if="loading" class=":uno: size-4 text-gray-500" />
            <MdiWebRefresh v-else class=":uno: size-4 text-gray-500 group-hover:text-blue-600" />
          </div>
        </template>
      </FormKit>

      <div class=":uno: grid grid-cols-1 gap-x-4 sm:grid-cols-2">
        <FormKit name="name" label="站点名称" type="text" validation="required" placeholder="例如：GitHub" />
        <FormKit
          v-if="groupOptions.length"
          name="groupName"
          label="所属分组"
          type="select"
          :options="groupOptions"
          validation="required"
        />
      </div>

      <FormKit
        name="icon"
        label="站点图标（可选）"
        type="attachment"
        :accepts="['image/*']"
        help="留空时前台会自动加载该站点的 favicon，加载失败则展示首字母徽标"
      />
      <FormKit
        name="description"
        label="站点简介（可选）"
        type="textarea"
        placeholder="一句话描述站点用途，便于前台搜索直达"
      />
    </FormKit>

    <template #footer>
      <VSpace>
        <VButton :loading="isSubmitting" type="secondary" @click="submitForm('navsite-form')">
          保存
        </VButton>
        <VButton @click="modal?.close()">取消</VButton>
      </VSpace>
    </template>
  </VModal>
</template>

<style scoped>
.zn-edit-preview {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  margin-bottom: 18px;
  border-radius: 12px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
}
.zn-edit-tile {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.06);
}
.zn-edit-tile img {
  width: 28px;
  height: 28px;
  object-fit: contain;
}
.zn-edit-tile span {
  font-size: 18px;
  font-weight: 700;
  color: #2563eb;
}
.zn-edit-meta {
  min-width: 0;
  flex: 1;
}
.zn-edit-title {
  font-size: 14px;
  font-weight: 600;
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.zn-edit-url {
  font-size: 12px;
  color: #64748b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.zn-edit-desc {
  margin-top: 2px;
  font-size: 12px;
  color: #94a3b8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
