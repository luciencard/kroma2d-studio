"""Lecture d'une planche Kroma2D (PNG + JSON générique) avec Pygame."""
import json
import sys


class KromaSheet:
    def __init__(self, png_path, json_path):
        import pygame

        with open(json_path, encoding="utf-8") as handle:
            data = json.load(handle)
        image = pygame.image.load(png_path).convert_alpha()
        self.frames = []
        for item in data["frames"]:
            r = item["frame"]
            self.frames.append(image.subsurface((r["x"], r["y"], r["w"], r["h"])))
        self.durations = [max(1, f["duration"]) for f in data["frames"]]
        self.tags = {t["name"]: (t["from"], min(t["to"], len(self.frames) - 1)) for t in data["tags"]}

    def frame_at(self, milliseconds, tag=None):
        """Image à afficher après `milliseconds` de lecture en boucle."""
        first, last = self.tags.get(tag, (0, len(self.frames) - 1))
        time = milliseconds % sum(self.durations[first:last + 1])
        for index in range(first, last + 1):
            if time < self.durations[index]:
                return self.frames[index]
            time -= self.durations[index]
        return self.frames[last]


def main():
    import pygame

    if len(sys.argv) < 3:
        sys.exit("Usage : python kroma_pygame.py planche.png planche.json [tag]")
    pygame.init()
    screen = pygame.display.set_mode((480, 270))
    sheet = KromaSheet(sys.argv[1], sys.argv[2])
    tag = sys.argv[3] if len(sys.argv) > 3 else None
    clock = pygame.time.Clock()
    while not any(event.type == pygame.QUIT for event in pygame.event.get()):
        screen.fill((34, 34, 37))
        image = pygame.transform.scale_by(sheet.frame_at(pygame.time.get_ticks(), tag), 4)
        screen.blit(image, image.get_rect(center=(240, 135)))
        pygame.display.flip()
        clock.tick(60)
    pygame.quit()


if __name__ == "__main__":
    main()
