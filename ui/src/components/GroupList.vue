<script lang="ts" setup>
import type { NavGroup, NavGroupList, NavSiteList } from "../types/index";
import { axiosInstance } from "@halo-dev/api-client";
import {
  Dialog,
  IconAddCircle,
  IconList,
  Toast,
  VButton,
  VDropdown,
  VDropdownItem,
  VLoading,
} from "@halo-dev/components";
import { useQuery } from "@tanstack/vue-query";
import { useRouteQuery } from "@vueuse/router";
import { computed, ref, watch } from "vue";
import { VueDraggable } from "vue-draggable-plus";
import GroupEditingModal from "./GroupEditingModal.vue";

const emit = defineEmits<{
  (event: "select", group: string): void;
  (event: "loaded", groups: NavGroup[]): void;
}>();

const groupEditingModal = ref(false);
const updateGroup = ref<NavGroup>();
const selectedGroup = useRouteQuery<string>("nav-group", "");
const groups = ref<NavGroup[]>([]);
const totalSiteCount = ref(0);

async function computeGroupCounts() {
  try {
    const { data: allData } = await axiosInstance.get<NavSiteList>(
      "/apis/api.zenNavigator.lik.cc/v1alpha1/navsites",
      { params: { page: 1, size: 1 } }
    );
    totalSiteCount.value = allData.total ?? 0;
  } catch {
    totalSiteCount.value = 0;
  }

  if (!groups.value?.length) return;
  await Promise.all(
    groups.value.map(async (group) => {
      try {
        const { data } = await axiosInstance.get<NavSiteList>(
          "/apis/api.zenNavigator.lik.cc/v1alpha1/navsites",
          { params: { page: 1, size: 1, group: group.metadata.name } }
        );
        const count = data.total ?? (data.items?.length || 0);
        group.status = { ...(group.status || {}), siteCount: count };
      } catch {
        group.status = { ...(group.status || {}), siteCount: 0 };
      }
    })
  );
}

const { refetch, isLoading } = useQuery<NavGroup[]>({
  queryKey: ["plugin:zen-navigator:groups"],
  queryFn: async () => {
    const { data } = await axiosInstance.get<NavGroupList>(
      "/apis/zenNavigator.lik.cc/v1alpha1/navgroup"
    );
    return (data.items || [])
      .map((group) => {
        if (group.spec) {
          group.spec.priority = group.spec.priority || 0;
        }
        return group;
      })
      .sort((a, b) => (a.spec?.priority || 0) - (b.spec?.priority || 0));
  },
  refetchInterval(data) {
    return data?.some((g) => !!g.metadata.deletionTimestamp) ? 1000 : false;
  },
  async onSuccess(data) {
    groups.value = data;
    emit("loaded", data);
    await computeGroupCounts();

    if (selectedGroup.value) {
      const names = data.map((g) => g.metadata.name);
      if (names.includes(selectedGroup.value)) {
        emit("select", selectedGroup.value);
      } else {
        selectedGroup.value = "";
        emit("select", "");
      }
    } else {
      emit("select", "");
    }
  },
  refetchOnWindowFocus: false,
});

watch(
  () => groups.value?.map((g) => g.metadata.name).join(","),
  async () => {
    await computeGroupCounts();
  }
);

const isAllSelected = computed(() => !selectedGroup.value);

const handleSaveInBatch = async () => {
  try {
    await Promise.all(
      groups.value.map((group, index) => {
        const updated: NavGroup = {
          ...group,
          spec: { ...group.spec, priority: index },
        };
        return axiosInstance.put(
          `/apis/zenNavigator.lik.cc/v1alpha1/navgroup/${group.metadata.name}`,
          updated
        );
      })
    );
    Toast.success("分组顺序已更新");
  } catch (e) {
    console.error(e);
    Toast.error("保存分组顺序失败");
  } finally {
    await refetch();
  }
};

const handleDelete = (group: NavGroup) => {
  Dialog.warning({
    title: `确定删除分组「${group.spec?.name}」吗？`,
    description: "分组删除后不可恢复，分组下原有站点将保留在「全部站点」中。",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await axiosInstance.delete(
          `/apis/zenNavigator.lik.cc/v1alpha1/navgroup/${group.metadata.name}`
        );
        Toast.success("分组已删除");
      } catch (e) {
        console.error(e);
        Toast.error("删除分组失败");
      } finally {
        await refetch();
      }
    },
  });
};

const handleOpenEditingModal = (group?: NavGroup) => {
  updateGroup.value = group;
  groupEditingModal.value = true;
};

const handleSelectAll = () => {
  selectedGroup.value = "";
  emit("select", "");
};

const handleSelectedClick = (group: NavGroup) => {
  selectedGroup.value = group.metadata.name;
  emit("select", group.metadata.name);
};

defineExpose({
  refetch,
  groups,
});
</script>

<template>
  <GroupEditingModal
    v-if="groupEditingModal"
    :group="updateGroup"
    @close="groupEditingModal = false; refetch()"
  />

  <aside class="zn-rail">
    <div class="zn-rail-head">
      <span class="zn-rail-title">站点分组</span>
      <VButton
        v-permission="['plugin:zen-navigator:manage']"
        size="xs"
        @click="handleOpenEditingModal(undefined)"
      >
        <template #icon>
          <IconAddCircle class=":uno: size-full" />
        </template>
        新建
      </VButton>
    </div>

    <div v-if="isLoading" class="zn-rail-loading">
      <VLoading />
    </div>

    <div v-else class="zn-rail-body">
      <button
        type="button"
        class="zn-rail-item"
        :class="{ 'is-active': isAllSelected }"
        @click="handleSelectAll"
      >
        <span class="zn-rail-dot is-all" />
        <span class="zn-rail-name">全部站点</span>
        <span class="zn-rail-badge">{{ totalSiteCount }}</span>
      </button>

      <div class="zn-rail-sep" />

      <div v-if="!groups.length" class="zn-rail-empty">
        暂无自定义分组<br />可点击右上角新建，或通过 JSON 导入自动创建
      </div>

      <VueDraggable
        v-else
        v-model="groups"
        class="zn-rail-list"
        group="group"
        handle=".zn-rail-drag"
        item-key="metadata.name"
        @update="handleSaveInBatch"
      >
        <div
          v-for="group in groups"
          :key="group.metadata.name"
          class="zn-rail-item"
          :class="{ 'is-active': selectedGroup === group.metadata.name }"
          @click="handleSelectedClick(group)"
        >
          <span class="zn-rail-drag" title="拖拽排序" @click.stop>
            <IconList class=":uno: size-3.5" />
          </span>
          <span class="zn-rail-name" :title="group.spec?.name">{{ group.spec?.name }}</span>
          <span class="zn-rail-badge">{{ group.status?.siteCount || 0 }}</span>

          <div
            v-permission="['plugin:zen-navigator:manage']"
            class="zn-rail-more"
            @click.stop
          >
            <VDropdown>
              <button type="button" class="zn-rail-more-btn" aria-label="分组操作">⋯</button>
              <template #popper>
                <VDropdownItem @click="handleOpenEditingModal(group)">重命名 / 排序</VDropdownItem>
                <VDropdownItem type="danger" @click="handleDelete(group)">删除分组</VDropdownItem>
              </template>
            </VDropdown>
          </div>
        </div>
      </VueDraggable>
    </div>
  </aside>
</template>

<style scoped>
.zn-rail {
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.zn-rail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid #f1f5f9;
}
.zn-rail-title {
  font-size: 13px;
  font-weight: 600;
  color: #0f172a;
}
.zn-rail-loading {
  padding: 28px 0;
}
.zn-rail-body {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.zn-rail-sep {
  height: 1px;
  background: #f1f5f9;
  margin: 6px 6px;
}
.zn-rail-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.zn-rail-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #334155;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}
.zn-rail-item:hover {
  background: #f8fafc;
  color: #0f172a;
}
.zn-rail-item.is-active {
  background: #eff6ff;
  color: #1d4ed8;
  font-weight: 600;
}
.zn-rail-item.is-active::before {
  content: "";
  position: absolute;
  left: 0;
  top: 7px;
  bottom: 7px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: #2563eb;
}
.zn-rail-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #2563eb;
  flex-shrink: 0;
}
.zn-rail-drag {
  display: inline-flex;
  align-items: center;
  color: #94a3b8;
  cursor: grab;
  opacity: 0.45;
  transition: opacity 0.14s ease;
  flex-shrink: 0;
}
.zn-rail-item:hover .zn-rail-drag {
  opacity: 1;
}
.zn-rail-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.zn-rail-badge {
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  padding: 1px 7px;
  border-radius: 999px;
  background: #f1f5f9;
  color: #64748b;
  flex-shrink: 0;
}
.zn-rail-item.is-active .zn-rail-badge {
  background: #dbeafe;
  color: #1d4ed8;
}
.zn-rail-more {
  opacity: 0;
  transition: opacity 0.14s ease;
  flex-shrink: 0;
}
.zn-rail-item:hover .zn-rail-more,
.zn-rail-item.is-active .zn-rail-more {
  opacity: 1;
}
.zn-rail-more-btn {
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #64748b;
  cursor: pointer;
  line-height: 22px;
  font-size: 14px;
}
.zn-rail-more-btn:hover {
  background: rgba(15, 23, 42, 0.08);
  color: #0f172a;
}
.zn-rail-empty {
  padding: 18px 10px;
  text-align: center;
  font-size: 12px;
  line-height: 1.6;
  color: #94a3b8;
}
</style>
