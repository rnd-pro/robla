"""The open palm of the example avatar as vector shapes: the hand's silhouette traced from the greeting-wave reference
sheet (the viewer's right hand), with the palm's creases and the finger joints drawn over it, in that sheet's pixels;
build-example.py places the hand on the rig by WRIST and TIP."""
import math

WRIST, TIP = (806, 770), (840, 620)

# Fingers: base centre, tip centre, half widths at base and tip; only the joint marks use them.
FINGERS = [
    ((820, 686), (840.5, 625), 6.6, 5.0),     # index
    ((837, 691), (873.5, 631), 6.6, 5.0),     # middle
    ((850, 701), (891.5, 653), 6.3, 4.8),     # ring
    ((856, 715), (895, 690.5), 5.6, 4.3),     # little
]
# The silhouette of the hand, traced from the reference's alpha: palm, fingers with the gaps between them, thumb and
# the wrist, which goes into the cuff.
OUTLINE = (
    "M842.3 619.7C843.5 619.1 843.3 619.9 843.7 620.3C844.2 620.7 844.6 620.8 844.8 622.2"
    "C845 623.6 846.7 622.1 844.8 628.8C842.9 635.5 835.8 654.5 833.4 662.4C831 670.3 830.7 673.6 830.2 676.2"
    "C829.7 678.8 829.1 679.2 830.4 678.1C831.7 676.9 834.9 673.8 838.2 669.2C841.5 664.6 845.8 657 850.4 650.4"
    "C855 643.8 862.5 633.8 865.8 629.8C869.2 625.8 868.8 627.2 870.4 626.4C872.1 625.7 874.7 625.2 875.9 625.1"
    "C877.2 625 877.6 625.5 878.1 625.9C878.6 626.3 878.7 626.1 878.8 627.2C878.8 628.3 881.1 627 878.3 632.3"
    "C875.5 637.6 865.5 653.1 862 659C858.6 664.9 859.1 665.1 857.6 667.6C856.1 670.1 854.2 672.1 853 674"
    "C851.8 676 850.8 678.1 850.4 679.4C850 680.8 849.7 682.1 850.5 682.1C851.3 682.1 853.7 680.6 855.2 679.2"
    "C856.8 677.9 857.3 676.2 859.8 673.8C862.2 671.3 865.6 668.9 869.7 664.7C873.9 660.6 881.1 652 884.8 648.8"
    "C888.5 645.6 890.3 645.7 892 645.4C893.7 645.1 894.5 646.2 895.1 646.9C895.7 647.6 895.8 648.4 895.6 649.6"
    "C895.4 650.8 894.7 652.6 894 654C893.2 655.4 894.8 653.5 891.2 658.2C887.6 662.9 876.9 676.6 872.2 682.2"
    "C867.5 687.8 865.3 688.9 862.8 691.8C860.3 694.7 858.4 697.8 857.4 699.4C856.4 701 855 701.8 856.8 701.4"
    "C858.6 701.1 863.4 699.7 868.3 697.3C873.2 695 882 689.5 886.3 687.3C890.7 685.2 892.6 684.9 894.4 684.4"
    "C896.1 683.9 896.1 684.1 896.8 684.2C897.6 684.3 898.4 684.7 899 685C899.6 685.4 900.2 686 900.4 686.4"
    "C900.7 686.8 900.7 687 900.5 687.7C900.3 688.3 900.2 688.9 899.2 690.2C898.1 691.4 899.7 691.3 894.2 695.2"
    "C888.7 699.1 871.9 709.7 866.4 713.4C860.9 717.1 863.1 715.6 861.3 717.3C859.4 718.9 859.2 718.7 855.3 723.3"
    "C851.3 727.8 842.6 739.3 837.7 744.7C832.8 750.2 828.8 750.9 825.8 755.8C822.9 760.7 821.6 770.9 820.1 774.1"
    "C818.6 777.3 819.8 774.9 817 775C814.2 775.1 806.8 775.1 803.4 774.6C800 774.2 799 773.3 796.7 772.3"
    "C794.3 771.3 791.2 769.8 789.4 768.6C787.6 767.4 786.6 766.2 785.8 765.2C785 764.2 784.3 765.7 784.5 762.7"
    "C784.7 759.6 786.5 750.2 786.9 746.9C787.3 743.7 787.4 745.8 786.9 743.1C786.5 740.4 785.2 736.3 784.2 730.8"
    "C783.2 725.3 781.5 716.7 781.1 709.9C780.7 703.1 781.9 694.1 781.9 690.1C781.9 686.1 781.3 688.1 781.1 685.9"
    "C780.9 683.8 781.4 681 780.8 677.2C780.2 673.4 777.9 665.9 777.5 663.3C777.1 660.7 778.2 662 778.6 661.6"
    "C779 661.2 779.1 661 780 661.2C781 661.3 783 661.9 784.3 662.7C785.7 663.4 786.9 664.4 788.2 665.8"
    "C789.6 667.1 791.1 668.9 792.2 670.8C793.3 672.7 793.9 673.6 794.8 677.2C795.7 680.8 796.7 689.6 797.4 692.6"
    "C798.1 695.6 798.3 694.6 798.8 695C799.3 695.5 799.1 696.2 800.3 695.1C801.4 694 803.3 692.5 805.6 688.6"
    "C807.9 684.8 811.7 677.4 814 672C816.3 666.6 816.6 663.2 819.4 656.4C822.2 649.6 828.2 636.5 831 631"
    "C833.9 625.5 834.7 625.4 836.5 623.5C838.4 621.6 841 620.2 842.3 619.7Z"
)
# The palm's creases where the reference has them.
# The shade is a band over the little finger's edge of the palm; art() clips it to the silhouette.
SHADE = "M866 700C856 716 846 728 838 737C831 746 829 752 829 760L829 790L818 790L819 757C820 748 823 741 827 734C832 726 840 717 849 707Z"
CREASES = ("M810 690C813 692 816 694 818 695M815 698C812 706 811 716 810 733M819 698C823 707 827 716 832 723"
           "M828 698C834 705 840 712 845 718M802 750C802 754 802 758 802 762M808 748C812 752 816 755 820 758")


def _p(x, y):
    return f"{x:.1f} {y:.1f}"


def _frame(a, b):
    """The unit direction from a to b and the normal to its right on screen (y down)."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = math.hypot(dx, dy)
    return (dx / n, dy / n), (-dy / n, dx / n)


def joints():
    """Small marks at the middle joints of the four fingers."""
    out = ""
    for base, tip, half_base, half_tip in FINGERS:
        (dx, dy), (nx, ny) = _frame(base, tip)
        cx, cy = (base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2
        w = (half_base + half_tip) / 2 * 0.45
        out += f"M{_p(cx - nx * w, cy - ny * w)}Q{_p(cx + dx * 1.2, cy + dy * 1.2)} {_p(cx + nx * w, cy + ny * w)}"
    return out


def shapes():
    return [OUTLINE]


_clips = 0


def art(transform, line, fill, shade):
    """The palm's markup; `transform` maps its path data into the target's coordinates."""
    global _clips
    _clips += 1
    clip = f"palm-{_clips}"
    silhouette = "".join(f'<path d="{transform(d)}"/>' for d in shapes())
    # The outline lies under the fill, so only its outer half shows, along the silhouette and in the gaps between the fingers.
    return (f'<clipPath id="{clip}">{silhouette}</clipPath>'
            f'<g fill="none" stroke="{line}" stroke-width="3.2" stroke-linejoin="round">{silhouette}</g>'
            f'<g fill="{fill}">{silhouette}</g>'
            f'<path d="{transform(SHADE)}" fill="{shade}" opacity=".55" clip-path="url(#{clip})"/>'
            f'<path d="{transform(CREASES)}" fill="none" stroke="{line}" stroke-width="1.1" stroke-linecap="round" opacity=".6"/>'
            f'<path d="{transform(joints())}" fill="none" stroke="{line}" stroke-width=".9" stroke-linecap="round" opacity=".45"/>')
