<script lang="ts" setup>
import JsonImportModal from "@/components/JsonImportModal.vue";
import NavSiteEditingModal from "@/components/NavSiteEditingModal.vue";
import UserBookmarksPanel from "@/components/UserBookmarksPanel.vue";
import type { NavGroup, NavSite, NavSiteList } from "@/types";
import { axiosInstance } from "@halo-dev/api-client";
import {
  Dialog,
  IconAddCircle,
  IconArrowLeft,
  IconArrowRight,
  IconList,
  Toast,
  VButton,
  VDropdown,
  VDropdownItem,
  VEmpty,
  VLoading,
  VPageHeader,
  VPagination,
  VSpace,
} from "@halo-dev/components";
import { useQuery } from "@tanstack/vue-query";
import { computed, ref, watch } from "vue";
import TablerDeviceGamepad3 from "~icons/streamline-freehand-color/website-development-browser-hand";
import { VueDraggable } from "vue-draggable-plus";
import GroupList from "../components/GroupList.vue";

interface NavOverview {
  groupCount: number;
  siteCount: number;
  userBookmarkCount: number;
  bookmarkUserCount: number;
  customWallpaperCount: number;
  allowCustomWallpaper: boolean;
  maxWallpaperSizeMb: number;
}

const activeTab = ref<"sites" | "bookmarks">("sites");
const viewMode = ref<"list" | "grid">("list");

const selectedSite = ref<NavSite | undefined>();
const selectedSiteNames = ref<string[]>([]);
const selectedGroup = ref<string>("");
const allGroups = ref<NavGroup[]>([]);
const editingModal = ref(false);
const importModal = ref(false);
const exporting = ref(false);
const quickUrl = ref("");
const quickAdding = ref(false);
const groupListRef = ref<InstanceType<typeof GroupList> | null>(null);

const page = ref(1);
const size = ref(20);
const total = ref(0);
const keyword = ref("");
const sites = ref<NavSite[]>([]);
const failedIcons = ref<Set<string>>(new Set());

const groupNameMap = computed(() => {
  const map: Record<string, string> = {};
  allGroups.value.forEach((g) => {
    map[g.metadata.name] = g.spec?.name || g.metadata.name;
  });
  return map;
});

const { data: overview, refetch: refetchOverview } = useQuery<NavOverview>({
  queryKey: ["plugin:zen-navigator:overview"],
  queryFn: async () => {
    const { data } = await axiosInstance.get<NavOverview>(
      "/apis/api.zenNavigator.lik.cc/v1alpha1/nav-overview"
    );
    return data;
  },
  refetchOnWindowFocus: false,
});

const { isLoading, refetch } = useQuery<NavSite[]>({
  queryKey: ["plugin:zen-navigator:sites", page, size, keyword, selectedGroup],
  queryFn: async () => {
    const { data } = await axiosInstance.get<NavSiteList>(
      "/apis/api.zenNavigator.lik.cc/v1alpha1/navsites",
      {
        params: {
          page: page.value,
          size: size.value,
          keyword: keyword.value || undefined,
          group: selectedGroup.value || undefined,
        },
      }
    );
    total.value = data.total;
    return (data.items || []).sort((a, b) => (a.spec?.priority || 0) - (b.spec?.priority || 0));
  },
  refetchInterval(data) {
    return data?.some((s) => !!s.metadata.deletionTimestamp) ? 1000 : false;
  },
  onSuccess(data) {
    sites.value = data;
    selectedSiteNames.value = [];
  },
  refetchOnWindowFocus: false,
});

watch([selectedGroup, keyword], () => {
  page.value = 1;
});

const checkedAll = computed({
  get: () => sites.value.length > 0 && selectedSiteNames.value.length === sites.value.length,
  set: (val: boolean) => {
    selectedSiteNames.value = val ? sites.value.map((s) => s.metadata.name) : [];
  },
});

const isChecked = (name: string) => selectedSiteNames.value.includes(name);

const toggleCheck = (name: string) => {
  const idx = selectedSiteNames.value.indexOf(name);
  if (idx >= 0) {
    selectedSiteNames.value.splice(idx, 1);
  } else {
    selectedSiteNames.value.push(name);
  }
};

const handleQuickAdd = async () => {
  const raw = quickUrl.value.trim();
  if (!raw || quickAdding.value) return;
  const normalizedUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    new URL(normalizedUrl);
  } catch {
    Toast.warning("请输入合法的网址，例如 https://github.com");
    return;
  }

  quickAdding.value = true;
  try {
    let title = "";
    let icon = "";
    let description = "";
    try {
      const { data } = await axiosInstance.get(
        "/apis/api.zenNavigator.lik.cc/v1alpha1/link-detail",
        { params: { url: normalizedUrl } }
      );
      title = data?.title || "";
      icon = data?.icon || "";
      description = data?.description || "";
    } catch {
      // fallback to hostname if remote site unreachable
    }
    if (!title) {
      title = new URL(normalizedUrl).hostname.replace(/^www\./, "");
    }

    const { data: impRes } = await axiosInstance.post(
      "/apis/api.zenNavigator.lik.cc/v1alpha1/navsites-import",
      {
        defaultGroupName: selectedGroup.value || allGroups.value[0]?.metadata.name || "",
        skipDuplicates: false,
        items: [{ name: title, url: normalizedUrl, desc: description, icon }],
      }
    );
    if (impRes.imported > 0) {
      quickUrl.value = "";
      Toast.success(`已极速添加「${title}」`);
      await pageRefetch();
    } else {
      Toast.warning("未能添加该网址，请检查地址格式");
    }
  } catch (e) {
    console.error(e);
    Toast.error("快速添加失败");
  } finally {
    quickAdding.value = false;
  }
};

const handleBatchMove = async (targetGroup: NavGroup) => {
  if (!selectedSiteNames.value.length) return;
  try {
    const { data } = await axiosInstance.post(
      "/apis/api.zenNavigator.lik.cc/v1alpha1/navsites-batch-move",
      {
        siteNames: selectedSiteNames.value,
        targetGroupName: targetGroup.metadata.name,
      }
    );
    Toast.success(`已将 ${data.moved ?? selectedSiteNames.value.length} 个站点移至「${targetGroup.spec?.name}」`);
    await pageRefetch();
  } catch (e) {
    console.error(e);
    Toast.error("批量移动失败");
  }
};

const handleSelectPrevious = () => {
  const idx = sites.value.findIndex((s) => s.metadata.name === selectedSite.value?.metadata.name);
  if (idx > 0) selectedSite.value = sites.value[idx - 1];
};

const handleSelectNext = () => {
  const idx = sites.value.findIndex((s) => s.metadata.name === selectedSite.value?.metadata.name);
  if (idx >= 0 && idx < sites.value.length - 1) selectedSite.value = sites.value[idx + 1];
};

const handleOpenEditingModal = (site?: NavSite) => {
  selectedSite.value = site;
  editingModal.value = true;
};

const handleCopyUrl = async (url: string) => {
  try {
    await navigator.clipboard.writeText(url);
    Toast.success("链接已复制");
  } catch {
    Toast.error("复制失败");
  }
};

const handleDeleteSingle = (site: NavSite) => {
  Dialog.warning({
    title: `确认删除「${site.spec.name}」吗？`,
    description: "删除之后将无法恢复。",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await axiosInstance.delete(`/apis/zenNavigator.lik.cc/v1alpha1/navsite/${site.metadata.name}`);
        Toast.success("删除成功");
      } catch (e) {
        console.error(e);
        Toast.error("删除失败");
      } finally {
        pageRefetch();
      }
    },
  });
};

const handleDeleteInBatch = () => {
  if (!selectedSiteNames.value.length) return;
  Dialog.warning({
    title: `确认删除选中的 ${selectedSiteNames.value.length} 个站点？`,
    description: "删除之后将无法恢复。",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await Promise.all(
          selectedSiteNames.value.map((name) =>
            axiosInstance.delete(`/apis/zenNavigator.lik.cc/v1alpha1/navsite/${name}`)
          )
        );
        Toast.success("批量删除成功");
      } catch (e) {
        console.error(e);
        Toast.error("部分站点删除失败");
      } finally {
        pageRefetch();
      }
    },
  });
};

const handleSaveOrder = async () => {
  try {
    const base = (page.value - 1) * size.value;
    await Promise.all(
      sites.value.map((site, index) => {
        const updated: NavSite = { ...site, spec: { ...site.spec, priority: base + index } };
        return axiosInstance.put(`/apis/zenNavigator.lik.cc/v1alpha1/navsite/${site.metadata.name}`, updated);
      })
    );
    Toast.success("排序已保存");
  } catch (e) {
    console.error(e);
    Toast.error("保存排序失败");
  } finally {
    refetch();
  }
};

const handleExportJson = async () => {
  exporting.value = true;
  try {
    const { data } = await axiosInstance.get("/apis/api.zenNavigator.lik.cc/v1alpha1/navsites-export");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `zen-navigator-sites-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    Toast.success(`已导出 ${Array.isArray(data) ? data.length : 0} 个站点`);
  } catch (e) {
    console.error(e);
    Toast.error("导出 JSON 失败");
  } finally {
    exporting.value = false;
  }
};

const pageRefetch = async () => {
  await Promise.all([groupListRef.value?.refetch(), refetch(), refetchOverview()]);
  selectedSiteNames.value = [];
};

const resolveFavicon = (site: NavSite) => {
  if (site.spec.icon && !site.spec.icon.startsWith("text:") && !site.spec.icon.startsWith("ri-")) {
    return site.spec.icon;
  }
  try {
    return `${new URL(site.spec.url).origin}/favicon.ico`;
  } catch {
    return "";
  }
};

const hostOf = (url?: string) => {
  try {
    return new URL(url || "").hostname.replace(/^www\./, "");
  } catch {
    return url || "";
  }
};

const firstChar = (name?: string) => (name?.trim() ? Array.from(name.trim())[0].toUpperCase() : "W");

const tintBg = (seed?: string) => {
  const palette = [
    { background: "var(--ui-color-info-soft)", color: "var(--ui-color-info-strong)" },
    { background: "var(--ui-color-success-soft)", color: "var(--ui-color-success-strong)" },
    { background: "var(--ui-color-warning-soft)", color: "var(--ui-color-warning-strong)" },
    { background: "var(--ui-color-danger-soft)", color: "var(--ui-color-danger-strong)" },
    { background: "var(--ui-color-primary-soft)", color: "var(--ui-color-primary-strong)" },
    { background: "var(--ui-color-surface-muted)", color: "var(--ui-color-foreground-secondary)" },
  ];
  let h = 0;
  const s = seed || "z";
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % palette.length;
  return palette[Math.abs(h)];
};

const markIconFailed = (name: string) => {
  const next = new Set(failedIcons.value);
  next.add(name);
  failedIcons.value = next;
};
</script>

<template>
  <NavSiteEditingModal
    v-if="editingModal"
    :site="selectedSite"
    :group="selectedGroup"
    :groups="allGroups"
    @close="editingModal = false; refetch()"
    @saved="pageRefetch"
  >
    <template #append-actions>
      <span class=":uno: cursor-pointer" @click="handleSelectPrevious"><IconArrowLeft /></span>
      <span class=":uno: cursor-pointer" @click="handleSelectNext"><IconArrowRight /></span>
    </template>
  </NavSiteEditingModal>

  <JsonImportModal
    v-if="importModal"
    :default-group="selectedGroup"
    @close="importModal = false"
    @imported="pageRefetch"
  />

  <VPageHeader title="禅导航">
    <template #icon>
      <TablerDeviceGamepad3 />
    </template>
    <template #actions>
      <VSpace>
        <VButton v-permission="['plugin:zen-navigator:manage']" size="sm" @click="importModal = true">
          JSON 导入
        </VButton>
        <VButton size="sm" :loading="exporting" @click="handleExportJson">导出 JSON</VButton>
        <RouterLink to="/plugins/ZenNavigator?tab=basics">
          <VButton size="sm">插件设置</VButton>
        </RouterLink>
        <a href="/nav" target="_blank" rel="noopener noreferrer">
          <VButton color="neutral" variant="solid" size="sm">打开导航页 ↗</VButton>
        </a>
      </VSpace>
    </template>
  </VPageHeader>

  <div data-zen-navigator-ui class=":uno: zn-wrap">
    <!-- 概览指标条 -->
    <div class=":uno: zn-stats">
      <div class=":uno: zn-stat">
        <span class=":uno: zn-stat-label">公共站库</span>
        <div class=":uno: zn-stat-val">{{ overview?.siteCount ?? total }}</div>
        <span class=":uno: zn-stat-sub">前台默认展示与在线站库</span>
      </div>
      <div class=":uno: zn-stat">
        <span class=":uno: zn-stat-label">站点分组</span>
        <div class=":uno: zn-stat-val">{{ overview?.groupCount ?? allGroups.length }}</div>
        <span class=":uno: zn-stat-sub">支持拖拽排序与自动建组</span>
      </div>
      <div class=":uno: zn-stat is-click" @click="activeTab = 'bookmarks'">
        <span class=":uno: zn-stat-label">用户私人书签</span>
        <div class=":uno: zn-stat-val">{{ overview?.userBookmarkCount ?? 0 }}</div>
        <span class=":uno: zn-stat-sub">{{ overview?.bookmarkUserCount ?? 0 }} 位登录用户独立保存</span>
      </div>
      <RouterLink to="/plugins/ZenNavigator?tab=basics" class=":uno: zn-stat is-click">
        <span class=":uno: zn-stat-label">自定义壁纸</span>
        <div class=":uno: zn-stat-val">{{ overview?.customWallpaperCount ?? 0 }}</div>
        <span class=":uno: zn-stat-sub">
          {{ overview?.allowCustomWallpaper === false ? "已关闭上传" : `单张上限 ${overview?.maxWallpaperSizeMb ?? 5} MB` }}
        </span>
      </RouterLink>
    </div>

    <!-- 工作区主切换 -->
    <div class=":uno: zn-tabs">
      <button
        type="button"
        class=":uno: zn-tab"
        :class="{ ':uno: is-active': activeTab === 'sites' }"
        @click="activeTab = 'sites'"
      >
        公共站库管理
        <span class=":uno: zn-tab-pill">{{ overview?.siteCount ?? total }}</span>
      </button>
      <button
        type="button"
        class=":uno: zn-tab"
        :class="{ ':uno: is-active': activeTab === 'bookmarks' }"
        @click="activeTab = 'bookmarks'"
      >
        用户私人书签
        <span class=":uno: zn-tab-pill">{{ overview?.userBookmarkCount ?? 0 }}</span>
      </button>
    </div>

    <!-- Tab 1: 公共站库与分组 -->
    <div v-if="activeTab === 'sites'" class=":uno: zn-layout">
      <div class=":uno: zn-side">
        <GroupList
          ref="groupListRef"
          @select="selectedGroup = $event"
          @loaded="allGroups = $event"
        />
      </div>

      <div class=":uno: zn-main">
        <!-- 极速粘贴网址添加条 -->
        <form
          v-permission="['plugin:zen-navigator:manage']"
          class=":uno: zn-quick"
          @submit.prevent="handleQuickAdd"
        >
          <span class=":uno: zn-quick-tag">极速添加</span>
          <input
            v-model="quickUrl"
            type="text"
            class=":uno: zn-quick-input"
            :disabled="quickAdding"
            placeholder="粘贴任意网址（如 github.com）并回车，自动解析标题、图标与简介…"
          />
          <VButton
            color="neutral"
            variant="solid"
            size="xs"
            :loading="quickAdding"
            :disabled="!quickUrl.trim()"
            @click="handleQuickAdd"
          >
            解析并添加
          </VButton>
        </form>

        <!-- 主站点容器 -->
        <div class=":uno: zn-card">
          <div class=":uno: zn-toolbar">
            <div class=":uno: zn-toolbar-l">
              <input v-model="checkedAll" type="checkbox" class=":uno: zn-check" />

              <template v-if="selectedSiteNames.length">
                <span class=":uno: zn-sel-info">已选 <b>{{ selectedSiteNames.length }}</b> 项</span>
                <VDropdown v-if="allGroups.length" v-permission="['plugin:zen-navigator:manage']">
                  <VButton size="xs">移动到分组 ▾</VButton>
                  <template #popper>
                    <VDropdownItem
                      v-for="g in allGroups"
                      :key="g.metadata.name"
                      @click="handleBatchMove(g)"
                    >
                      {{ g.spec?.name }}
                    </VDropdownItem>
                  </template>
                </VDropdown>
                <VButton
                  v-permission="['plugin:zen-navigator:manage']"
                  color="danger"
                  size="xs"
                  @click="handleDeleteInBatch"
                >
                  批量删除
                </VButton>
                <button type="button" class=":uno: zn-link-btn" @click="selectedSiteNames = []">
                  取消选择
                </button>
              </template>

              <template v-else>
                <input
                  v-model="keyword"
                  type="search"
                  placeholder="搜索名称、域名、简介…"
                  class=":uno: zn-search"
                />
              </template>
            </div>

            <div class=":uno: zn-toolbar-r">
              <div class=":uno: zn-view-seg" role="group" aria-label="切换视图">
                <button
                  type="button"
                  :class="{ ':uno: is-active': viewMode === 'list' }"
                  @click="viewMode = 'list'"
                >
                  列表
                </button>
                <button
                  type="button"
                  :class="{ ':uno: is-active': viewMode === 'grid' }"
                  @click="viewMode = 'grid'"
                >
                  卡片
                </button>
              </div>
              <VButton
                v-permission="['plugin:zen-navigator:manage']"
                color="neutral"
                variant="solid"
                size="xs"
                @click="handleOpenEditingModal()"
              >
                <template #icon><IconAddCircle class=":uno: size-full" /></template>
                新增站点
              </VButton>
            </div>
          </div>

          <div v-if="isLoading" class=":uno: zn-state-box">
            <VLoading />
          </div>

          <div v-else-if="!sites.length" class=":uno: zn-state-box">
            <VEmpty
              title="当前没有站点"
              message="可在上方「极速添加」粘贴网址回车入库，或点击 JSON 批量导入（内置 90+ 精选站点）"
            >
              <template #actions>
                <VSpace>
                  <VButton size="sm" @click="refetch()">刷新</VButton>
                  <VButton v-permission="['plugin:zen-navigator:manage']" size="sm" @click="importModal = true">
                    JSON 批量导入
                  </VButton>
                  <VButton
                    v-permission="['plugin:zen-navigator:manage']"
                    color="neutral"
                    variant="solid"
                    size="sm"
                    @click="handleOpenEditingModal()"
                  >
                    新增站点
                  </VButton>
                </VSpace>
              </template>
            </VEmpty>
          </div>

          <!-- 列表视图 -->
          <VueDraggable
            v-else-if="viewMode === 'list'"
            v-model="sites"
            class=":uno: zn-list"
            group="navsite"
            handle=".zn-drag"
            item-key="metadata.name"
            tag="div"
            @update="handleSaveOrder"
          >
            <div
              v-for="site in sites"
              :key="site.metadata.name"
              class=":uno: zn-row"
              :class="{ ':uno: is-selected': isChecked(site.metadata.name) }"
            >
              <span class=":uno: zn-drag" title="拖拽调整顺序">
                <IconList class=":uno: size-3.5" />
              </span>

              <input
                :checked="isChecked(site.metadata.name)"
                type="checkbox"
                class=":uno: zn-check"
                @change="toggleCheck(site.metadata.name)"
              />

              <div
                class=":uno: zn-ico"
                :style="(!resolveFavicon(site) || failedIcons.has(site.metadata.name)) ? tintBg(site.spec.name) : undefined"
                @click="handleOpenEditingModal(site)"
              >
                <img
                  v-if="resolveFavicon(site) && !failedIcons.has(site.metadata.name)"
                  :src="resolveFavicon(site)"
                  :alt="site.spec.name"
                  referrerpolicy="no-referrer"
                  @error="markIconFailed(site.metadata.name)"
                />
                <span v-else>{{ firstChar(site.spec.name) }}</span>
              </div>

              <div class=":uno: zn-row-main" @click="handleOpenEditingModal(site)">
                <div class=":uno: zn-row-top">
                  <span class=":uno: zn-row-name">{{ site.spec.name }}</span>
                  <span class=":uno: zn-row-host">{{ hostOf(site.spec.url) }}</span>
                  <span v-if="!selectedGroup && site.spec.groupName" class=":uno: zn-row-group">
                    {{ groupNameMap[site.spec.groupName] || "未分类" }}
                  </span>
                </div>
                <div v-if="site.spec.description" class=":uno: zn-row-desc">
                  {{ site.spec.description }}
                </div>
              </div>

              <div class=":uno: zn-row-acts">
                <button type="button" class=":uno: zn-act" @click="handleCopyUrl(site.spec.url)">复制</button>
                <a :href="site.spec.url" target="_blank" rel="noopener noreferrer" class=":uno: zn-act">访问 ↗</a>
                <button
                  v-permission="['plugin:zen-navigator:manage']"
                  type="button"
                  class=":uno: zn-act"
                  @click="handleOpenEditingModal(site)"
                >
                  编辑
                </button>
                <button
                  v-permission="['plugin:zen-navigator:manage']"
                  type="button"
                  class=":uno: zn-act is-danger"
                  @click="handleDeleteSingle(site)"
                >
                  删除
                </button>
              </div>
            </div>
          </VueDraggable>

          <!-- 精致卡片视图 -->
          <VueDraggable
            v-else
            v-model="sites"
            class=":uno: zn-grid"
            group="navsite"
            handle=".zn-gcard-drag"
            item-key="metadata.name"
            tag="div"
            @update="handleSaveOrder"
          >
            <div
              v-for="site in sites"
              :key="site.metadata.name"
              class=":uno: zn-gcard"
              :class="{ ':uno: is-selected': isChecked(site.metadata.name) }"
              @click="handleOpenEditingModal(site)"
            >
              <div class=":uno: zn-gcard-head">
                <input
                  :checked="isChecked(site.metadata.name)"
                  type="checkbox"
                  class=":uno: zn-check"
                  @click.stop
                  @change="toggleCheck(site.metadata.name)"
                />
                <span class=":uno: zn-gcard-drag" title="拖拽排序" @click.stop>
                  <IconList class=":uno: size-3.5" />
                </span>
                <span v-if="!selectedGroup && site.spec.groupName" class=":uno: zn-row-group" style="margin-left: auto">
                  {{ groupNameMap[site.spec.groupName] || "未分类" }}
                </span>
                <div class=":uno: zn-gcard-acts" @click.stop>
                  <a :href="site.spec.url" target="_blank" rel="noopener noreferrer" class=":uno: zn-act">↗</a>
                  <button
                    v-permission="['plugin:zen-navigator:manage']"
                    type="button"
                    class=":uno: zn-act is-danger"
                    @click="handleDeleteSingle(site)"
                  >
                    删
                  </button>
                </div>
              </div>
              <div class=":uno: zn-gcard-body">
                <div
                  class=":uno: zn-ico is-lg"
                  :style="(!resolveFavicon(site) || failedIcons.has(site.metadata.name)) ? tintBg(site.spec.name) : undefined"
                >
                  <img
                    v-if="resolveFavicon(site) && !failedIcons.has(site.metadata.name)"
                    :src="resolveFavicon(site)"
                    :alt="site.spec.name"
                    referrerpolicy="no-referrer"
                    @error="markIconFailed(site.metadata.name)"
                  />
                  <span v-else>{{ firstChar(site.spec.name) }}</span>
                </div>
                <div class=":uno: zn-gcard-info">
                  <div class=":uno: zn-row-name">{{ site.spec.name }}</div>
                  <div class=":uno: zn-row-host">{{ hostOf(site.spec.url) }}</div>
                  <div v-if="site.spec.description" class=":uno: zn-row-desc">
                    {{ site.spec.description }}
                  </div>
                </div>
              </div>
            </div>
          </VueDraggable>

          <div class=":uno: zn-footer">
            <VPagination
              v-model:page="page"
              v-model:size="size"
              :total="total"
              :size-options="[20, 30, 50, 100]"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- Tab 2: 用户私人书签审计与收录 -->
    <UserBookmarksPanel
      v-else
      :groups="allGroups"
      @promoted="pageRefetch"
    />
  </div>
</template>

<style scoped>
@layer halo-plugins.ZenNavigator {
  .zn-wrap {
    padding: 16px 20px 28px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  /* 4-KPI 指标卡 */
  .zn-stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }
  .zn-stat {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 14px 16px;
    border-radius: var(--ui-radius-xl);
    background: var(--ui-color-surface);
    border: 1px solid var(--ui-color-border);
    text-decoration: none;
    color: inherit;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .zn-stat.is-click {
    cursor: pointer;
  }
  .zn-stat.is-click:hover {
    border-color: var(--ui-color-border-strong);
    box-shadow: var(--ui-shadow-sm);
  }
  .zn-stat-label {
    font-size: 12px;
    font-weight: 500;
    color: var(--ui-color-foreground-muted);
  }
  .zn-stat-val {
    font-size: 24px;
    font-weight: 700;
    line-height: 1.2;
    color: var(--ui-color-foreground);
    font-variant-numeric: tabular-nums;
  }
  .zn-stat-sub {
    font-size: 11.5px;
    color: var(--ui-color-foreground-subtle);
  }

  /* 顶部工作区 Tab */
  .zn-tabs {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px;
    border-radius: var(--ui-radius-lg);
    background: var(--ui-color-surface-muted);
    width: fit-content;
  }
  .zn-tab {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 14px;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: transparent;
    color: var(--ui-color-foreground-secondary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .zn-tab.is-active {
    background: var(--ui-color-surface);
    color: var(--ui-color-foreground);
    font-weight: 600;
    box-shadow: var(--ui-shadow-xs);
  }
  .zn-tab-pill {
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--ui-color-surface-fill);
    color: var(--ui-color-foreground-secondary);
  }
  .zn-tab.is-active .zn-tab-pill {
    background: var(--ui-color-primary-soft);
    color: var(--ui-color-primary-strong);
  }

  /* 主双栏 */
  .zn-layout {
    display: flex;
    gap: 14px;
    align-items: flex-start;
  }
  .zn-side {
    width: 264px;
    flex-shrink: 0;
  }
  .zn-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  /* 极速添加条 */
  .zn-quick {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border-radius: var(--ui-radius-xl);
    background: var(--ui-color-surface);
    border: 1px solid var(--ui-color-border);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .zn-quick:focus-within {
    border-color: var(--ui-color-ring);
    box-shadow: 0 0 0 var(--ui-focus-ring-width) var(--ui-color-primary-soft);
  }
  .zn-quick-tag {
    flex-shrink: 0;
    padding: 2px 8px;
    border-radius: var(--ui-radius-md);
    background: var(--ui-color-primary-soft);
    color: var(--ui-color-primary-strong);
    font-size: 11.5px;
    font-weight: 600;
  }
  .zn-quick-input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    font-size: 13px;
    color: var(--ui-color-foreground);
    outline: none;
  }
  .zn-quick-input::placeholder {
    color: var(--ui-color-foreground-subtle);
  }

  /* 主站点卡片 */
  .zn-card {
    background: var(--ui-color-surface);
    border: 1px solid var(--ui-color-border);
    border-radius: var(--ui-radius-xl);
    overflow: hidden;
  }
  .zn-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    background: var(--ui-color-surface-subtle);
    border-bottom: 1px solid var(--ui-color-border);
  }
  .zn-toolbar-l,
  .zn-toolbar-r {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .zn-check {
    width: 15px;
    height: 15px;
    accent-color: var(--ui-color-primary);
    cursor: pointer;
    flex-shrink: 0;
  }
  .zn-search {
    width: 240px;
    height: 32px;
    padding: 0 11px;
    border: 1px solid var(--ui-color-input);
    border-radius: var(--ui-radius-lg);
    background: var(--ui-color-surface);
    font-size: 12.5px;
    color: var(--ui-color-foreground);
    outline: none;
  }
  .zn-search:focus {
    border-color: var(--ui-color-ring);
    box-shadow: 0 0 0 var(--ui-focus-ring-width) var(--ui-color-primary-soft);
  }
  .zn-sel-info {
    font-size: 12.5px;
    color: var(--ui-color-foreground-secondary);
  }
  .zn-link-btn {
    border: 0;
    background: transparent;
    font-size: 12px;
    color: var(--ui-color-foreground-muted);
    cursor: pointer;
  }
  .zn-link-btn:hover {
    color: var(--ui-color-foreground);
  }
  .zn-view-seg {
    display: inline-flex;
    padding: 2px;
    border-radius: var(--ui-radius-lg);
    background: var(--ui-color-surface-muted);
  }
  .zn-view-seg button {
    border: 0;
    background: transparent;
    padding: 4px 10px;
    border-radius: var(--ui-radius-md);
    font-size: 12px;
    color: var(--ui-color-foreground-secondary);
    cursor: pointer;
  }
  .zn-view-seg button.is-active {
    background: var(--ui-color-surface);
    color: var(--ui-color-foreground);
    font-weight: 600;
    box-shadow: var(--ui-shadow-xs);
  }

  .zn-state-box {
    padding: 36px 16px;
  }

  /* 列表行 */
  .zn-list {
    display: flex;
    flex-direction: column;
  }
  .zn-row {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--ui-color-border);
    transition: background-color 0.12s ease;
  }
  .zn-row:last-child {
    border-bottom: 0;
  }
  .zn-row:hover {
    background: var(--ui-color-surface-hover);
  }
  .zn-row.is-selected {
    background: var(--ui-color-primary-soft);
  }
  .zn-drag {
    color: var(--ui-color-foreground-subtle);
    cursor: grab;
    opacity: 0.5;
    display: inline-flex;
    flex-shrink: 0;
  }
  .zn-row:hover .zn-drag {
    opacity: 1;
  }
  .zn-ico {
    width: 38px;
    height: 38px;
    border-radius: var(--ui-radius-lg);
    background: var(--ui-color-surface-subtle);
    border: 1px solid var(--ui-color-border);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    flex-shrink: 0;
    cursor: pointer;
    font-size: 15px;
    font-weight: 700;
  }
  .zn-ico.is-lg {
    width: 44px;
    height: 44px;
    border-radius: var(--ui-radius-xl);
  }
  .zn-ico img {
    width: 24px;
    height: 24px;
    object-fit: contain;
  }
  .zn-ico.is-lg img {
    width: 28px;
    height: 28px;
  }
  .zn-row-main {
    flex: 1;
    min-width: 0;
    cursor: pointer;
  }
  .zn-row-top {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .zn-row-name {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ui-color-foreground);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .zn-row-host {
    font-size: 12px;
    color: var(--ui-color-foreground-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .zn-row-group {
    flex-shrink: 0;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--ui-color-surface-muted);
    color: var(--ui-color-foreground-secondary);
    font-size: 11px;
    font-weight: 500;
  }
  .zn-row-desc {
    margin-top: 2px;
    font-size: 12px;
    color: var(--ui-color-foreground-subtle);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .zn-row-acts {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }
  .zn-act {
    padding: 4px 8px;
    border: 0;
    border-radius: var(--ui-radius-md);
    background: transparent;
    color: var(--ui-color-foreground-secondary);
    font-size: 12px;
    text-decoration: none;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
  }
  .zn-act:hover {
    background: var(--ui-color-surface-muted);
    color: var(--ui-color-foreground);
  }
  .zn-act.is-danger:hover {
    background: var(--ui-color-danger-soft);
    color: var(--ui-color-danger-strong);
  }

  /* 精致卡片视图 */
  .zn-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    padding: 14px;
  }
  .zn-gcard {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--ui-color-border);
    border-radius: var(--ui-radius-xl);
    background: var(--ui-color-surface);
    cursor: pointer;
    transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
  }
  .zn-gcard:hover {
    border-color: var(--ui-color-border-strong);
    box-shadow: var(--ui-shadow-md);
    transform: translateY(-1px);
  }
  .zn-gcard.is-selected {
    border-color: var(--ui-color-primary);
    background: var(--ui-color-primary-soft);
  }
  .zn-gcard-head {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .zn-gcard-drag {
    color: var(--ui-color-foreground-subtle);
    cursor: grab;
    display: inline-flex;
  }
  .zn-gcard-acts {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-left: auto;
  }
  .zn-gcard-body {
    display: flex;
    align-items: center;
    gap: 11px;
    min-width: 0;
  }
  .zn-gcard-info {
    min-width: 0;
    flex: 1;
  }

  .zn-footer {
    padding: 10px 14px;
    border-top: 1px solid var(--ui-color-border);
    background: var(--ui-color-surface-subtle);
  }

  @media (max-width: 1100px) {
    .zn-stats {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .zn-layout {
      flex-direction: column;
    }
    .zn-side {
      width: 100%;
    }
    .zn-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 640px) {
    .zn-stats,
    .zn-grid {
      grid-template-columns: 1fr;
    }
    .zn-search {
      width: 100%;
    }
  }
}
</style>
