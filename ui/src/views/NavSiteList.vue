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
  const palette = ["#eff6ff", "#ecfdf5", "#fef3c7", "#fdf2f8", "#f3e8ff", "#ecfeff"];
  const colors = ["#1d4ed8", "#047857", "#b45309", "#be185d", "#6d28d9", "#0e7490"];
  let h = 0;
  const s = seed || "z";
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % palette.length;
  return { background: palette[Math.abs(h)], color: colors[Math.abs(h)] };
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
          <VButton type="secondary" size="sm">打开导航页 ↗</VButton>
        </a>
      </VSpace>
    </template>
  </VPageHeader>

  <div class="zn-wrap">
    <!-- 概览指标条 -->
    <div class="zn-stats">
      <div class="zn-stat">
        <span class="zn-stat-label">公共站库</span>
        <div class="zn-stat-val">{{ overview?.siteCount ?? total }}</div>
        <span class="zn-stat-sub">前台默认展示与在线站库</span>
      </div>
      <div class="zn-stat">
        <span class="zn-stat-label">站点分组</span>
        <div class="zn-stat-val">{{ overview?.groupCount ?? allGroups.length }}</div>
        <span class="zn-stat-sub">支持拖拽排序与自动建组</span>
      </div>
      <div class="zn-stat is-click" @click="activeTab = 'bookmarks'">
        <span class="zn-stat-label">用户私人书签</span>
        <div class="zn-stat-val">{{ overview?.userBookmarkCount ?? 0 }}</div>
        <span class="zn-stat-sub">{{ overview?.bookmarkUserCount ?? 0 }} 位登录用户独立保存</span>
      </div>
      <RouterLink to="/plugins/ZenNavigator?tab=basics" class="zn-stat is-click">
        <span class="zn-stat-label">自定义壁纸</span>
        <div class="zn-stat-val">{{ overview?.customWallpaperCount ?? 0 }}</div>
        <span class="zn-stat-sub">
          {{ overview?.allowCustomWallpaper === false ? "已关闭上传" : `单张上限 ${overview?.maxWallpaperSizeMb ?? 5} MB` }}
        </span>
      </RouterLink>
    </div>

    <!-- 工作区主切换 -->
    <div class="zn-tabs">
      <button
        type="button"
        class="zn-tab"
        :class="{ 'is-active': activeTab === 'sites' }"
        @click="activeTab = 'sites'"
      >
        公共站库管理
        <span class="zn-tab-pill">{{ overview?.siteCount ?? total }}</span>
      </button>
      <button
        type="button"
        class="zn-tab"
        :class="{ 'is-active': activeTab === 'bookmarks' }"
        @click="activeTab = 'bookmarks'"
      >
        用户私人书签
        <span class="zn-tab-pill">{{ overview?.userBookmarkCount ?? 0 }}</span>
      </button>
    </div>

    <!-- Tab 1: 公共站库与分组 -->
    <div v-if="activeTab === 'sites'" class="zn-layout">
      <div class="zn-side">
        <GroupList
          ref="groupListRef"
          @select="selectedGroup = $event"
          @loaded="allGroups = $event"
        />
      </div>

      <div class="zn-main">
        <!-- 极速粘贴网址添加条 -->
        <form
          v-permission="['plugin:zen-navigator:manage']"
          class="zn-quick"
          @submit.prevent="handleQuickAdd"
        >
          <span class="zn-quick-tag">极速添加</span>
          <input
            v-model="quickUrl"
            type="text"
            class="zn-quick-input"
            :disabled="quickAdding"
            placeholder="粘贴任意网址（如 github.com）并回车，自动解析标题、图标与简介…"
          />
          <VButton
            type="secondary"
            size="xs"
            :loading="quickAdding"
            :disabled="!quickUrl.trim()"
            @click="handleQuickAdd"
          >
            解析并添加
          </VButton>
        </form>

        <!-- 主站点容器 -->
        <div class="zn-card">
          <div class="zn-toolbar">
            <div class="zn-toolbar-l">
              <input v-model="checkedAll" type="checkbox" class="zn-check" />

              <template v-if="selectedSiteNames.length">
                <span class="zn-sel-info">已选 <b>{{ selectedSiteNames.length }}</b> 项</span>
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
                  type="danger"
                  size="xs"
                  @click="handleDeleteInBatch"
                >
                  批量删除
                </VButton>
                <button type="button" class="zn-link-btn" @click="selectedSiteNames = []">
                  取消选择
                </button>
              </template>

              <template v-else>
                <input
                  v-model="keyword"
                  type="search"
                  placeholder="搜索名称、域名、简介…"
                  class="zn-search"
                />
              </template>
            </div>

            <div class="zn-toolbar-r">
              <div class="zn-view-seg" role="group" aria-label="切换视图">
                <button
                  type="button"
                  :class="{ 'is-active': viewMode === 'list' }"
                  @click="viewMode = 'list'"
                >
                  列表
                </button>
                <button
                  type="button"
                  :class="{ 'is-active': viewMode === 'grid' }"
                  @click="viewMode = 'grid'"
                >
                  卡片
                </button>
              </div>
              <VButton
                v-permission="['plugin:zen-navigator:manage']"
                type="secondary"
                size="xs"
                @click="handleOpenEditingModal()"
              >
                <template #icon><IconAddCircle class=":uno: size-full" /></template>
                新增站点
              </VButton>
            </div>
          </div>

          <div v-if="isLoading" class="zn-state-box">
            <VLoading />
          </div>

          <div v-else-if="!sites.length" class="zn-state-box">
            <VEmpty
              title="当前没有站点"
              message="可在上方「极速添加」粘贴网址回车入库，或点击 JSON 批量导入（内置 90+ 精选站点）"
            >
              <template #actions>
                <VSpace>
                  <VButton size="sm" @click="refetch">刷新</VButton>
                  <VButton v-permission="['plugin:zen-navigator:manage']" size="sm" @click="importModal = true">
                    JSON 批量导入
                  </VButton>
                  <VButton
                    v-permission="['plugin:zen-navigator:manage']"
                    type="secondary"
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
            class="zn-list"
            group="navsite"
            handle=".zn-drag"
            item-key="metadata.name"
            tag="div"
            @update="handleSaveOrder"
          >
            <div
              v-for="site in sites"
              :key="site.metadata.name"
              class="zn-row"
              :class="{ 'is-selected': isChecked(site.metadata.name) }"
            >
              <span class="zn-drag" title="拖拽调整顺序">
                <IconList class=":uno: size-3.5" />
              </span>

              <input
                :checked="isChecked(site.metadata.name)"
                type="checkbox"
                class="zn-check"
                @change="toggleCheck(site.metadata.name)"
              />

              <div
                class="zn-ico"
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

              <div class="zn-row-main" @click="handleOpenEditingModal(site)">
                <div class="zn-row-top">
                  <span class="zn-row-name">{{ site.spec.name }}</span>
                  <span class="zn-row-host">{{ hostOf(site.spec.url) }}</span>
                  <span v-if="!selectedGroup && site.spec.groupName" class="zn-row-group">
                    {{ groupNameMap[site.spec.groupName] || "未分类" }}
                  </span>
                </div>
                <div v-if="site.spec.description" class="zn-row-desc">
                  {{ site.spec.description }}
                </div>
              </div>

              <div class="zn-row-acts">
                <button type="button" class="zn-act" @click="handleCopyUrl(site.spec.url)">复制</button>
                <a :href="site.spec.url" target="_blank" rel="noopener noreferrer" class="zn-act">访问 ↗</a>
                <button
                  v-permission="['plugin:zen-navigator:manage']"
                  type="button"
                  class="zn-act"
                  @click="handleOpenEditingModal(site)"
                >
                  编辑
                </button>
                <button
                  v-permission="['plugin:zen-navigator:manage']"
                  type="button"
                  class="zn-act is-danger"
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
            class="zn-grid"
            group="navsite"
            handle=".zn-gcard-drag"
            item-key="metadata.name"
            tag="div"
            @update="handleSaveOrder"
          >
            <div
              v-for="site in sites"
              :key="site.metadata.name"
              class="zn-gcard"
              :class="{ 'is-selected': isChecked(site.metadata.name) }"
              @click="handleOpenEditingModal(site)"
            >
              <div class="zn-gcard-head">
                <input
                  :checked="isChecked(site.metadata.name)"
                  type="checkbox"
                  class="zn-check"
                  @click.stop
                  @change="toggleCheck(site.metadata.name)"
                />
                <span class="zn-gcard-drag" title="拖拽排序" @click.stop>
                  <IconList class=":uno: size-3.5" />
                </span>
                <span v-if="!selectedGroup && site.spec.groupName" class="zn-row-group" style="margin-left: auto">
                  {{ groupNameMap[site.spec.groupName] || "未分类" }}
                </span>
                <div class="zn-gcard-acts" @click.stop>
                  <a :href="site.spec.url" target="_blank" rel="noopener noreferrer" class="zn-act">↗</a>
                  <button
                    v-permission="['plugin:zen-navigator:manage']"
                    type="button"
                    class="zn-act is-danger"
                    @click="handleDeleteSingle(site)"
                  >
                    删
                  </button>
                </div>
              </div>
              <div class="zn-gcard-body">
                <div
                  class="zn-ico is-lg"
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
                <div class="zn-gcard-info">
                  <div class="zn-row-name">{{ site.spec.name }}</div>
                  <div class="zn-row-host">{{ hostOf(site.spec.url) }}</div>
                  <div v-if="site.spec.description" class="zn-row-desc">
                    {{ site.spec.description }}
                  </div>
                </div>
              </div>
            </div>
          </VueDraggable>

          <div class="zn-footer">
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
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  text-decoration: none;
  color: inherit;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.zn-stat.is-click {
  cursor: pointer;
}
.zn-stat.is-click:hover {
  border-color: #cbd5e1;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.05);
}
.zn-stat-label {
  font-size: 12px;
  font-weight: 500;
  color: #64748b;
}
.zn-stat-val {
  font-size: 24px;
  font-weight: 700;
  line-height: 1.2;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
}
.zn-stat-sub {
  font-size: 11.5px;
  color: #94a3b8;
}

/* 顶部工作区 Tab */
.zn-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 10px;
  background: #f1f5f9;
  width: fit-content;
}
.zn-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 14px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #475569;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}
.zn-tab.is-active {
  background: #ffffff;
  color: #0f172a;
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
}
.zn-tab-pill {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  padding: 1px 7px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
}
.zn-tab.is-active .zn-tab-pill {
  background: #eff6ff;
  color: #1d4ed8;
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
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.zn-quick:focus-within {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.08);
}
.zn-quick-tag {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 6px;
  background: #eff6ff;
  color: #1d4ed8;
  font-size: 11.5px;
  font-weight: 600;
}
.zn-quick-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font-size: 13px;
  color: #0f172a;
  outline: none;
}
.zn-quick-input::placeholder {
  color: #94a3b8;
}

/* 主站点卡片 */
.zn-card {
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  overflow: hidden;
}
.zn-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  background: #f8fafc;
  border-bottom: 1px solid #e5e7eb;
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
  accent-color: #2563eb;
  cursor: pointer;
  flex-shrink: 0;
}
.zn-search {
  width: 240px;
  height: 32px;
  padding: 0 11px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  background: #ffffff;
  font-size: 12.5px;
  color: #0f172a;
  outline: none;
}
.zn-search:focus {
  border-color: #2563eb;
}
.zn-sel-info {
  font-size: 12.5px;
  color: #334155;
}
.zn-link-btn {
  border: 0;
  background: transparent;
  font-size: 12px;
  color: #64748b;
  cursor: pointer;
}
.zn-link-btn:hover {
  color: #0f172a;
}
.zn-view-seg {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  background: #e2e8f0;
}
.zn-view-seg button {
  border: 0;
  background: transparent;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  color: #475569;
  cursor: pointer;
}
.zn-view-seg button.is-active {
  background: #ffffff;
  color: #0f172a;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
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
  border-bottom: 1px solid #f1f5f9;
  transition: background-color 0.12s ease;
}
.zn-row:last-child {
  border-bottom: 0;
}
.zn-row:hover {
  background: #f8fafc;
}
.zn-row.is-selected {
  background: #eff6ff;
}
.zn-drag {
  color: #94a3b8;
  cursor: grab;
  opacity: 0.4;
  display: inline-flex;
  flex-shrink: 0;
}
.zn-row:hover .zn-drag {
  opacity: 1;
}
.zn-ico {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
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
  border-radius: 12px;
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
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.zn-row-host {
  font-size: 12px;
  color: #64748b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.zn-row-group {
  flex-shrink: 0;
  padding: 1px 7px;
  border-radius: 999px;
  background: #f1f5f9;
  color: #475569;
  font-size: 11px;
  font-weight: 500;
}
.zn-row-desc {
  margin-top: 2px;
  font-size: 12px;
  color: #94a3b8;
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
  border-radius: 6px;
  background: transparent;
  color: #475569;
  font-size: 12px;
  text-decoration: none;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}
.zn-act:hover {
  background: #e2e8f0;
  color: #0f172a;
}
.zn-act.is-danger:hover {
  background: #fee2e2;
  color: #dc2626;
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
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  background: #ffffff;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
}
.zn-gcard:hover {
  border-color: #cbd5e1;
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.06);
  transform: translateY(-1px);
}
.zn-gcard.is-selected {
  border-color: #2563eb;
  background: #f8fbff;
}
.zn-gcard-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.zn-gcard-drag {
  color: #94a3b8;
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
  border-top: 1px solid #f1f5f9;
  background: #fafafa;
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
</style>
