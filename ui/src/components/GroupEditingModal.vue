<script lang="ts" setup>
import type { NavGroup } from "@/types";
import { submitForm } from "@formkit/core";
import { axiosInstance } from "@halo-dev/api-client";
import { Toast, VButton, VModal, VSpace } from "@halo-dev/components";
import { computed, onMounted, ref, useTemplateRef } from "vue";

const cloneDeep = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const props = withDefaults(
  defineProps<{
    group?: NavGroup;
  }>(),
  {
    group: undefined,
  }
);

const emit = defineEmits<{
  (event: "close"): void;
  (event: "saved", group: NavGroup): void;
}>();

const initialFormState: NavGroup = {
  metadata: {
    name: "",
    generateName: "nav-group-",
  },
  spec: {
    name: "",
    icon: "",
    inTopMenu: false,
    priority: 0,
  },
  kind: "NavGroup",
  apiVersion: "zenNavigator.lik.cc/v1alpha1",
};

const formState = ref<NavGroup>(cloneDeep(initialFormState));
const isSubmitting = ref(false);
const modal = useTemplateRef<InstanceType<typeof VModal> | null>("modal");

const isUpdateMode = computed(() => !!formState.value.metadata.creationTimestamp);
const modalTitle = computed(() => (isUpdateMode.value ? "编辑分组" : "新建分组"));

onMounted(() => {
  if (props.group) {
    formState.value = cloneDeep(props.group);
  }
});

const handleSaveGroup = async () => {
  try {
    isSubmitting.value = true;
    if (isUpdateMode.value) {
      const { data } = await axiosInstance.put<NavGroup>(
        `/apis/zenNavigator.lik.cc/v1alpha1/navgroup/${formState.value.metadata.name}`,
        formState.value
      );
      emit("saved", data);
      Toast.success("分组已更新");
    } else {
      const { data } = await axiosInstance.post<NavGroup>(
        `/apis/zenNavigator.lik.cc/v1alpha1/navgroup`,
        formState.value
      );
      emit("saved", data);
      Toast.success("分组已创建");
    }
    modal.value?.close();
  } catch (e) {
    console.error(e);
    Toast.error("保存分组失败");
  } finally {
    isSubmitting.value = false;
  }
};
</script>

<template>
  <VModal ref="modal" :title="modalTitle" :width="480" @close="emit('close')">
    <div data-zen-navigator-ui>
      <FormKit
        id="nav-group-form"
        v-model="formState.spec"
        name="nav-group-form"
        :actions="false"
        :config="{ validationVisibility: 'submit' }"
        type="form"
        @submit="handleSaveGroup"
      >
        <FormKit
          name="name"
          label="分组名称"
          type="text"
          placeholder="例如：常用工具、开发文档、设计灵感"
          validation="required"
        />
        <FormKit
          name="priority"
          label="排序权重"
          type="number"
          help="数值越小排序越靠前，也可在左侧列表直接拖拽调整顺序"
        />
      </FormKit>
    </div>

    <template #footer>
      <VSpace>
        <VButton
          :loading="isSubmitting"
          color="neutral"
          variant="solid"
          @click="submitForm('nav-group-form')"
        >
          保存
        </VButton>
        <VButton @click="modal?.close()">取消</VButton>
      </VSpace>
    </template>
  </VModal>
</template>
