import type { LunchMenu } from "./menu.ts";

export async function connectWelstory(id: string, password: string) {
  const { WelstoryPlusClient } = await import("@pmh-only/welplan2-welstory-plus")
    .catch(() => {
      throw new Error("Welstory Plus 패키지를 불러올 수 없습니다. npm run setup으로 설치와 빌드를 확인하세요.");
    });
  return new WelstoryPlusClient({ username: id, password });
}

type WelstoryClient = Awaited<ReturnType<typeof connectWelstory>>;

export class WelstoryDenied extends Error {
  constructor() {
    super("웰스토리가 PC의 연결 요청을 거부했습니다 (HTTP 403).");
  }
}

function checkAccess(error: unknown) {
  if (error instanceof Error && "statusCode" in error && error.statusCode === 403) throw new WelstoryDenied();
}

function serviceError(error: unknown, message: string) {
  checkAccess(error);
  return new Error(message);
}

export async function listRestaurants(client: WelstoryClient) {
  try {
    return await client.getRestaurants();
  } catch (error) {
    throw serviceError(error, "웰스토리 식당 목록 조회에 실패했습니다. 계정과 서비스 연결을 확인하세요.");
  }
}

export async function prepareLunchLookup(
  client: WelstoryClient,
  restaurantId: string,
) {
  const restaurants = await listRestaurants(client);
  const restaurant = restaurants.find(({ id }) => id === restaurantId);
  if (!restaurant) {
    throw new Error("지정한 식당이 즐겨찾기에 없습니다. 웰스토리 앱의 즐겨찾기와 WELSTORY_RESTAURANT_ID를 확인하세요.");
  }

  const mealTimes = await client.getMealTimes(restaurant).catch(error => {
    throw serviceError(error, "웰스토리 식사 시간 조회에 실패했습니다.");
  });
  const lunchTimes = mealTimes.filter(({ type, name }) =>
    type === "lunch" || (type === undefined && name.trim() === "중식"),
  );

  return async (date: string) => {
    const menus: LunchMenu[] = [];
    for (const { id } of lunchTimes) {
      const courses = await client.getMenus(restaurant, date, id).catch(error => {
        throw serviceError(error, `${date} 웰스토리 중식 조회에 실패했습니다.`);
      });
      for (const menu of courses) {
        if ((menu.date && menu.date !== date) || (menu.restaurantId && menu.restaurantId !== restaurantId)) {
          throw new Error("조회한 식단의 날짜 또는 식당이 일치하지 않습니다.");
        }
        // Some sites return only the main dish in the course listing.
        if (menu.components.length <= 1 && menu.hallNo && menu.courseType) {
          try {
            const dishes = await client.getMenuDetail(restaurant, date, id, menu.hallNo, menu.courseType);
            if (dishes.length) menu.components = dishes;
          } catch (error) {
            checkAccess(error);
            console.warn("반찬 상세 조회에 실패해 기본 메뉴 정보로 표시합니다.");
          }
        }
        menus.push(menu);
      }
    }
    return { restaurantName: restaurant.name, menus };
  };
}

export async function fetchLunch(client: WelstoryClient, restaurantId: string, date: string) {
  const lookup = await prepareLunchLookup(client, restaurantId);
  return lookup(date);
}
