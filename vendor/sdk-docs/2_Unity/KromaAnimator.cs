using System;
using System.Collections.Generic;
using UnityEngine;

/// Lit un sprite sheet + JSON générique exporté par Kroma2D Studio (Assets/Resources).
[RequireComponent(typeof(SpriteRenderer))]
public class KromaAnimator : MonoBehaviour
{
    [Serializable] class Rect4 { public int x, y, w, h; }
    [Serializable] class Frame { public string filename; public Rect4 frame; public float duration; }
    [Serializable] class Tag { public string name; public int from, to; }
    [Serializable] class Sheet { public List<Frame> frames; public List<Tag> tags; }

    [SerializeField] string sheetName = "hero_sheet";
    [SerializeField] string startTag = "";
    [SerializeField] float pixelsPerUnit = 16f;
    [SerializeField] bool loop = true;

    SpriteRenderer view;
    Sprite[] sprites;
    Sheet data;
    int first, last, index;
    float clock;

    public event Action Finished;

    void Awake()
    {
        view = GetComponent<SpriteRenderer>();
        var texture = Resources.Load<Texture2D>(sheetName);
        var json = Resources.Load<TextAsset>(sheetName);
        if (texture == null || json == null) { Debug.LogError($"Planche Kroma2D introuvable : {sheetName}"); enabled = false; return; }
        data = JsonUtility.FromJson<Sheet>(json.text);
        sprites = new Sprite[data.frames.Count];
        for (int i = 0; i < sprites.Length; i++)
        {
            var r = data.frames[i].frame;
            // Unity compte les lignes depuis le bas de la texture.
            sprites[i] = Sprite.Create(texture, new Rect(r.x, texture.height - r.y - r.h, r.w, r.h), new Vector2(0.5f, 0f), pixelsPerUnit);
        }
        Play(startTag);
    }

    public void Play(string tag)
    {
        var t = data.tags?.Find(x => x.name == tag);
        first = t != null ? t.from : 0;
        last = t != null ? Mathf.Min(t.to, sprites.Length - 1) : sprites.Length - 1;
        index = first; clock = 0f; view.sprite = sprites[index]; enabled = true;
    }

    void Update()
    {
        clock += Time.deltaTime * 1000f;
        while (clock >= Mathf.Max(1f, data.frames[index].duration))
        {
            clock -= Mathf.Max(1f, data.frames[index].duration);
            if (index < last) index++;
            else if (loop) index = first;
            else { Finished?.Invoke(); enabled = false; return; }
            view.sprite = sprites[index];
        }
    }
}
